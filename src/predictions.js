'use strict';

const { query } = require('./db');

/**
 * Módulo de predicción de ventas.
 *
 * Combina dos técnicas simples pero robustas sobre el histórico de ventas:
 *   1. Media móvil (promedio de los últimos días).
 *   2. Regresión lineal (tendencia) por mínimos cuadrados.
 *
 * La predicción final pondera ambas y nunca devuelve valores negativos.
 */

/** Ventas agregadas por día (todas las figuras) en los últimos `days` días. */
async function dailySalesTotals(days = 60) {
  const { rows } = await query(
    `SELECT to_char(created_at, 'YYYY-MM-DD') AS day,
            SUM(total)::float  AS revenue,
            COUNT(*)::int      AS tickets
     FROM sales
     WHERE created_at >= now() - ($1 || ' days')::interval
     GROUP BY day
     ORDER BY day ASC`,
    [String(days)]
  );
  return rows;
}

/** Unidades vendidas por día para una figura concreta. */
async function dailyUnitsForFunko(funkoId, days = 90) {
  const { rows } = await query(
    `SELECT to_char(s.created_at, 'YYYY-MM-DD') AS day,
            SUM(si.quantity)::int AS units
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     WHERE si.funko_id = $1
       AND s.created_at >= now() - ($2 || ' days')::interval
     GROUP BY day
     ORDER BY day ASC`,
    [funkoId, String(days)]
  );
  return rows;
}

/** Regresión lineal por mínimos cuadrados. Devuelve {slope, intercept}. */
function linearRegression(points) {
  const n = points.length;
  if (n === 0) return { slope: 0, intercept: 0 };
  if (n === 1) return { slope: 0, intercept: points[0].y };

  let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  for (const p of points) {
    sumX += p.x;
    sumY += p.y;
    sumXY += p.x * p.y;
    sumXX += p.x * p.x;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return { slope: 0, intercept: sumY / n };
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  return { slope, intercept };
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

/** Serie diaria continua (rellenando 0 los días sin datos) para los últimos `days` días. */
function buildContinuousSeries(records, valueKey, days) {
  const map = new Map(records.map((r) => [r.day, Number(r[valueKey]) || 0]));
  const series = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    series.push({ day: key, value: map.get(key) || 0 });
  }
  return series;
}

/** Pronóstico general de ingresos para los próximos `horizon` días. */
async function forecastRevenue(horizon = 7, lookback = 60) {
  const records = await dailySalesTotals(lookback);
  const series = buildContinuousSeries(records, 'revenue', lookback);
  const values = series.map((s) => s.value);

  const points = series.map((s, i) => ({ x: i, y: s.value }));
  const { slope, intercept } = linearRegression(points);

  const recent = values.slice(-7);
  const movingAvg = mean(recent.length ? recent : values);

  const forecast = [];
  const today = new Date();
  for (let h = 1; h <= horizon; h++) {
    const x = series.length - 1 + h;
    const trend = slope * x + intercept;
    const predicted = Math.max(0, 0.6 * trend + 0.4 * movingAvg);
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() + h);
    forecast.push({
      day: d.toISOString().slice(0, 10),
      predicted_revenue: Math.round(predicted * 100) / 100,
    });
  }

  return {
    horizon,
    lookback,
    history: series,
    trend_slope: Math.round(slope * 10000) / 10000,
    moving_average: Math.round(movingAvg * 100) / 100,
    forecast,
    total_predicted: Math.round(forecast.reduce((a, f) => a + f.predicted_revenue, 0) * 100) / 100,
  };
}

/** Predicción de demanda (unidades) por figura y recomendación de reabastecimiento. */
async function forecastDemandPerFunko(horizon = 14, lookback = 90) {
  const { rows: funkos } = await query(
    `SELECT id, name, series, stock, min_stock FROM funkos WHERE active = TRUE`
  );
  const results = [];

  for (const f of funkos) {
    const records = await dailyUnitsForFunko(f.id, lookback);
    const totalUnits = records.reduce((a, r) => a + (Number(r.units) || 0), 0);

    const dailyRate = totalUnits / lookback;
    const predictedDemand = Math.round(dailyRate * horizon * 100) / 100;
    const stock = Number(f.stock);
    const minStock = Number(f.min_stock) || 0;

    const daysOfStock = dailyRate > 0 ? Math.round((stock / dailyRate) * 10) / 10 : null;
    const target = predictedDemand + minStock;
    const restock = Math.max(0, Math.ceil(target - stock));

    results.push({
      funko_id: f.id,
      name: f.name,
      series: f.series,
      current_stock: stock,
      min_stock: minStock,
      units_sold_period: totalUnits,
      daily_rate: Math.round(dailyRate * 1000) / 1000,
      predicted_demand: predictedDemand,
      days_of_stock: daysOfStock,
      recommended_restock: restock,
      stockout_risk: daysOfStock != null && daysOfStock <= horizon,
    });
  }

  results.sort((a, b) => {
    if (a.stockout_risk !== b.stockout_risk) return a.stockout_risk ? -1 : 1;
    return b.predicted_demand - a.predicted_demand;
  });

  return { horizon, lookback, items: results };
}

/** Top de figuras más vendidas por unidades en el periodo. */
async function topSellers(days = 30, limit = 10) {
  const { rows } = await query(
    `SELECT si.funko_id,
            si.name,
            SUM(si.quantity)::int   AS units,
            SUM(si.subtotal)::float AS revenue
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     WHERE s.created_at >= now() - ($1 || ' days')::interval
     GROUP BY si.funko_id, si.name
     ORDER BY units DESC
     LIMIT $2`,
    [String(days), limit]
  );
  return rows;
}

module.exports = {
  forecastRevenue,
  forecastDemandPerFunko,
  topSellers,
  dailySalesTotals,
};
