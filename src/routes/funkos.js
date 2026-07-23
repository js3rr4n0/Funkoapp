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

  await log({ action: 'funko.crear', entity: 'funko', entity_id: funko.id, message: `Figura creada: ${funko.name}`, meta: b });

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

  // Nuevos valores (mantienen el actual si no se envía el campo).
  const next = {
    name: b.name != null ? String(b.name).trim() : existing.name,
    series: b.series != null ? b.series : existing.series,
    number: b.number != null ? b.number : existing.number,
    barcode: b.barcode != null ? b.barcode : existing.barcode,
    category: b.category != null ? b.category : existing.category,
    cost: b.cost != null ? Number(b.cost) : Number(existing.cost),
    price: b.price != null ? Number(b.price) : Number(existing.price),
    min_stock: b.min_stock != null ? Number.parseInt(b.min_stock, 10) : existing.min_stock,
    image_url: b.image_url != null ? b.image_url : existing.image_url,
  };

  // Detecta qué campos (no-stock) cambiaron, con su antes -> después.
  const labels = {
    name: 'nombre', series: 'serie', number: 'número', barcode: 'código',
    category: 'categoría', cost: 'costo', price: 'precio', min_stock: 'stock mínimo', image_url: 'imagen',
  };
  const changes = [];
  for (const key of Object.keys(next)) {
    const before = key === 'cost' || key === 'price' ? Number(existing[key]) : existing[key];
    if (String(before ?? '') !== String(next[key] ?? '')) {
      changes.push({ campo: labels[key], antes: before, despues: next[key] });
    }
  }

  const { rows } = await query(
    `UPDATE funkos SET
       name = $1, series = $2, number = $3, barcode = $4, category = $5,
       cost = $6, price = $7, min_stock = $8, image_url = $9, updated_at = now()
     WHERE id = $10 RETURNING *`,
    [next.name, next.series, next.number, next.barcode, next.category, next.cost, next.price, next.min_stock, next.image_url, existing.id]
  );
  let updated = rows[0];

  // Si cambió el stock/cantidad, se registra automáticamente como AJUSTE (movimiento).
  if (b.stock != null && Number.parseInt(b.stock, 10) !== existing.stock) {
    const newStock = Number.parseInt(b.stock, 10);
    const result = await applyMovement({
      funko_id: existing.id,
      type: 'ajuste',
      quantity: newStock,
      reason: 'Ajuste manual (edición de figura)',
    });
    updated = result.funko || updated;
    changes.push({ campo: 'cantidad/stock', antes: existing.stock, despues: newStock });
  }

  // Registra en el log el detalle de lo que cambió.
  if (changes.length) {
    const resumen = changes.map((c) => `${c.campo}: ${c.antes} → ${c.despues}`).join(', ');
    await log({
      action: 'funko.editar',
      entity: 'funko',
      entity_id: existing.id,
      message: `Figura editada "${existing.name}": ${resumen}`,
      meta: { changes },
    });
  } else {
    await log({ action: 'funko.editar', entity: 'funko', entity_id: existing.id, message: `Figura "${existing.name}" guardada sin cambios` });
  }

  res.json(updated);
}));

// DELETE /api/funkos/:id  (baja lógica)
router.delete('/:id', ah(async (req, res) => {
  const { rows } = await query(`SELECT * FROM funkos WHERE id = $1`, [req.params.id]);
  const existing = rows[0];
  if (!existing) return res.status(404).json({ error: 'Figura no encontrada' });
  await query(`UPDATE funkos SET active = FALSE, updated_at = now() WHERE id = $1`, [existing.id]);
  await log({ action: 'funko.eliminar', entity: 'funko', entity_id: existing.id, level: 'warn', message: `Figura dada de baja: ${existing.name}` });
  res.json({ ok: true });
}));

module.exports = router;
