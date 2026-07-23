'use strict';

const { query } = require('./db');
const { log } = require('./logger');

/** Traduce los errores RAISE EXCEPTION de Postgres a códigos de la app. */
function mapDbError(err) {
  const msg = err.message || '';
  const m = msg.match(/(NOT_FOUND|INSUFFICIENT_STOCK|INVALID):\s*(.*)/);
  if (m) {
    const e = new Error(m[2].trim());
    e.code = m[1];
    return e;
  }
  return err;
}

/**
 * Aplica un movimiento de stock de forma atómica (función create/apply en la BD).
 *
 * @param {Object} m
 * @param {number} m.funko_id
 * @param {'entrada'|'salida'|'ajuste'|'venta'} m.type
 * @param {number} m.quantity  - entrada/salida/venta: cantidad (>0). ajuste: nuevo stock absoluto (>=0).
 * @param {number} [m.unit_cost]
 * @param {string} [m.reason]
 * @param {string} [m.reference]
 * @returns {Promise<{funko: Object, stock_after: number}>}
 */
async function applyMovement(m) {
  try {
    const { rows } = await query(
      `SELECT apply_movement($1,$2,$3,$4,$5,$6) AS stock_after`,
      [
        Number(m.funko_id),
        m.type,
        Math.round(Number(m.quantity)),
        m.unit_cost != null ? Number(m.unit_cost) : null,
        m.reason || null,
        m.reference || null,
      ]
    );
    const stockAfter = rows[0].stock_after;

    const funkoRes = await query('SELECT * FROM funkos WHERE id = $1', [m.funko_id]);
    const funko = funkoRes.rows[0];

    await log({
      action: `movimiento.${m.type}`,
      entity: 'funko',
      entity_id: Number(m.funko_id),
      message: `${m.type} -> stock ${stockAfter}${funko ? ' (' + funko.name + ')' : ''}`,
      meta: { after: stockAfter, reason: m.reason, reference: m.reference },
    });

    return { funko, stock_after: stockAfter };
  } catch (err) {
    throw mapDbError(err);
  }
}

module.exports = { applyMovement, mapDbError };
