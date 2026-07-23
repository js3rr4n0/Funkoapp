'use strict';

const express = require('express');
const { query } = require('../db');
const ah = require('../async-handler');

const router = express.Router();

// GET /api/logs?level=&action=&limit=
router.get('/', ah(async (req, res) => {
  const { level, action } = req.query;
  const limit = Math.min(Number.parseInt(req.query.limit, 10) || 200, 1000);

  const clauses = [];
  const params = [];
  if (level) { params.push(level); clauses.push(`level = $${params.length}`); }
  if (action) { params.push(`%${action}%`); clauses.push(`action ILIKE $${params.length}`); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  params.push(limit);

  const { rows } = await query(
    `SELECT * FROM logs ${where} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
    params
  );
  res.json(rows);
}));

module.exports = router;
