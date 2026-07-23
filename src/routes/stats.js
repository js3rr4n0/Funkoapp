'use strict';

const express = require('express');
const { query } = require('../db');
const predictions = require('../predictions');
const ah = require('../async-handler');

const router = express.Router();

// GET /api/stats/dashboard
router.get('/dashboard', ah(async (req, res) => {
  const totals = (await query(`
    SELECT
      (SELECT COUNT(*) FROM funkos WHERE active = TRUE)::int                       AS total_funkos,
      (SELECT COALESCE(SUM(stock),0) FROM funkos WHERE active = TRUE)::int          AS total_units,
      (SELECT COALESCE(SUM(stock * cost),0) FROM funkos WHERE active = TRUE)::float AS inventory_cost,
      (SELECT COALESCE(SUM(stock * price),0) FROM funkos WHERE active = TRUE)::float AS inventory_value
  `)).rows[0];

  const today = (await query(`
    SELECT COALESCE(SUM(total),0)::float AS revenue, COUNT(*)::int AS tickets
    FROM sales WHERE created_at::date = now()::date
  `)).rows[0];

  const month = (await query(`
    SELECT COALESCE(SUM(total),0)::float AS revenue, COUNT(*)::int AS tickets
    FROM sales WHERE to_char(created_at, 'YYYY-MM') = to_char(now(), 'YYYY-MM')
  `)).rows[0];

  const profit = (await query(`
    SELECT COALESCE(SUM((unit_price - unit_cost) * quantity),0)::float AS profit
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE to_char(s.created_at, 'YYYY-MM') = to_char(now(), 'YYYY-MM')
  `)).rows[0];

  const lowStock = (await query(`
    SELECT id, name, stock, min_stock FROM funkos
    WHERE active = TRUE AND stock <= min_stock
    ORDER BY stock ASC
    LIMIT 20
  `)).rows;

  res.json({
    total_funkos: totals.total_funkos,
    total_units: totals.total_units,
    inventory_cost: round(totals.inventory_cost),
    inventory_value: round(totals.inventory_value),
    revenue_today: round(today.revenue),
    tickets_today: today.tickets,
    revenue_month: round(month.revenue),
    tickets_month: month.tickets,
    profit_month: round(profit.profit),
    low_stock: lowStock,
    low_stock_count: lowStock.length,
  });
}));

// GET /api/stats/sales-daily?days=30
router.get('/sales-daily', ah(async (req, res) => {
  const days = Math.min(Number.parseInt(req.query.days, 10) || 30, 365);
  res.json(await predictions.dailySalesTotals(days));
}));

// GET /api/stats/top-sellers?days=30&limit=10
router.get('/top-sellers', ah(async (req, res) => {
  const days = Math.min(Number.parseInt(req.query.days, 10) || 30, 365);
  const limit = Math.min(Number.parseInt(req.query.limit, 10) || 10, 50);
  res.json(await predictions.topSellers(days, limit));
}));

// GET /api/stats/forecast?horizon=7&lookback=60
router.get('/forecast', ah(async (req, res) => {
  const horizon = Math.min(Number.parseInt(req.query.horizon, 10) || 7, 90);
  const lookback = Math.min(Number.parseInt(req.query.lookback, 10) || 60, 365);
  res.json(await predictions.forecastRevenue(horizon, lookback));
}));

// GET /api/stats/demand?horizon=14&lookback=90
router.get('/demand', ah(async (req, res) => {
  const horizon = Math.min(Number.parseInt(req.query.horizon, 10) || 14, 90);
  const lookback = Math.min(Number.parseInt(req.query.lookback, 10) || 90, 365);
  res.json(await predictions.forecastDemandPerFunko(horizon, lookback));
}));

function round(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

module.exports = router;
