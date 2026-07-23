'use strict';

const express = require('express');
const { query } = require('../db');
const { log } = require('../logger');
const { applyMovement } = require('../inventory');
const ah = require('../async-handler');

const router = express.Router();

// GET /api/funkos?q=...
router.get('/', ah(async (req, res) => {
  const q = (req.query.q || '').trim();
  if (q) {
    const like = `%${q}%`;
    const { rows } = await query(
      `SELECT * FROM funkos
       WHERE active = TRUE AND (
         name ILIKE $1 OR series ILIKE $1 OR number ILIKE $1 OR barcode ILIKE $1 OR category ILIKE $1
       )
       ORDER BY name ASC`,
      [like]
    );
    return res.json(rows);
  }
  const { rows } = await query(`SELECT * FROM funkos WHERE active = TRUE ORDER BY name ASC`);
  res.json(rows);
}));

// GET /api/funkos/:id
router.get('/:id', ah(async (req, res) => {
  const { rows } = await query(`SELECT * FROM funkos WHERE id = $1`, [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Figura no encontrada' });
  res.json(rows[0]);
}));

// POST /api/funkos
router.post('/', ah(async (req, res) => {
  const b = req.body || {};
  if (!b.name || !String(b.name).trim()) {
    return res.status(400).json({ error: 'El nombre es obligatorio' });
  }

  const initialStock = Number.parseInt(b.stock, 10) || 0;

  const { rows } = await query(
    `INSERT INTO funkos (name, series, number, barcode, category, cost, price, stock, min_stock, image_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,0,$8,$9) RETURNING *`,
    [
      String(b.name).trim(),
      b.series || null,
      b.number || null,
      b.barcode || null,
      b.category || null,
      Number(b.cost) || 0,
      Number(b.price) || 0,
      Number.parseInt(b.min_stock, 10) || 0,
      b.image_url || null,
    ]
  );
  const funko = rows[0];

  log({ action: 'funko.crear', entity: 'funko', entity_id: funko.id, message: `Figura creada: ${funko.name}`, meta: b });

  if (initialStock > 0) {
    await applyMovement({
      funko_id: funko.id,
      type: 'entrada',
      quantity: initialStock,
      unit_cost: Number(b.cost) || 0,
      reason: 'Stock inicial',
    });
    funko.stock = initialStock;
  }

  res.status(201).json(funko);
}));

// PUT /api/funkos/:id  (edita datos; NO toca el stock directamente)
router.put('/:id', ah(async (req, res) => {
  const { rows: existingRows } = await query(`SELECT * FROM funkos WHERE id = $1`, [req.params.id]);
  const existing = existingRows[0];
  if (!existing) return res.status(404).json({ error: 'Figura no encontrada' });

  const b = req.body || {};
  const { rows } = await query(
    `UPDATE funkos SET
       name = $1, series = $2, number = $3, barcode = $4, category = $5,
       cost = $6, price = $7, min_stock = $8, image_url = $9, updated_at = now()
     WHERE id = $10 RETURNING *`,
    [
      b.name != null ? String(b.name).trim() : existing.name,
      b.series != null ? b.series : existing.series,
      b.number != null ? b.number : existing.number,
      b.barcode != null ? b.barcode : existing.barcode,
      b.category != null ? b.category : existing.category,
      b.cost != null ? Number(b.cost) : existing.cost,
      b.price != null ? Number(b.price) : existing.price,
      b.min_stock != null ? Number.parseInt(b.min_stock, 10) : existing.min_stock,
      b.image_url != null ? b.image_url : existing.image_url,
      existing.id,
    ]
  );

  log({ action: 'funko.editar', entity: 'funko', entity_id: existing.id, message: `Figura actualizada: ${existing.name}`, meta: b });
  res.json(rows[0]);
}));

// DELETE /api/funkos/:id  (baja lógica)
router.delete('/:id', ah(async (req, res) => {
  const { rows } = await query(`SELECT * FROM funkos WHERE id = $1`, [req.params.id]);
  const existing = rows[0];
  if (!existing) return res.status(404).json({ error: 'Figura no encontrada' });
  await query(`UPDATE funkos SET active = FALSE, updated_at = now() WHERE id = $1`, [existing.id]);
  log({ action: 'funko.eliminar', entity: 'funko', entity_id: existing.id, level: 'warn', message: `Figura dada de baja: ${existing.name}` });
  res.json({ ok: true });
}));

module.exports = router;
