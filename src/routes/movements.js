'use strict';

const express = require('express');
const { query } = require('../db');
const { applyMovement } = require('../inventory');
const ah = require('../async-handler');

const router = express.Router();

// GET /api/movements?funko_id=&type=&limit=
router.get('/', ah(async (req, res) => {
  const { funko_id, type } = req.query;
  const limit = Math.min(Number.parseInt(req.query.limit, 10) || 100, 500);

  const clauses = [];
  const params = [];
  if (funko_id) { params.push(funko_id); clauses.push(`m.funko_id = $${params.length}`); }
  if (type) { params.push(type); clauses.push(`m.type = $${params.length}`); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  params.push(limit);

  const { rows } = await query(
    `SELECT m.*, f.name AS funko_name
     FROM movements m
     LEFT JOIN funkos f ON f.id = m.funko_id
     ${where}
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT $${params.length}`,
    params
  );
  res.json(rows);
}));

// POST /api/movements   { funko_id, type, quantity, unit_cost?, reason? }
router.post('/', ah(async (req, res) => {
  const b = req.body || {};
  if (!b.funko_id) return res.status(400).json({ error: 'funko_id es obligatorio' });
  if (!['entrada', 'salida', 'ajuste'].includes(b.type)) {
    return res.status(400).json({ error: 'type debe ser entrada, salida o ajuste' });
  }

  try {
    const result = await applyMovement({
      funko_id: Number(b.funko_id),
      type: b.type,
      quantity: Number(b.quantity),
      unit_cost: b.unit_cost != null ? Number(b.unit_cost) : null,
      reason: b.reason || null,
    });
    res.status(201).json(result);
  } catch (err) {
    const status =
      err.code === 'NOT_FOUND' ? 404 :
      err.code === 'INSUFFICIENT_STOCK' ? 409 :
      err.code === 'INVALID' ? 400 : 500;
    res.status(status).json({ error: err.message });
  }
}));

module.exports = router;
