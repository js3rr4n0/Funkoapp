'use strict';

const express = require('express');
const { query } = require('../db');
const { log } = require('../logger');
const { mapDbError } = require('../inventory');
const ah = require('../async-handler');

const router = express.Router();

// GET /api/sales?limit=
router.get('/', ah(async (req, res) => {
  const limit = Math.min(Number.parseInt(req.query.limit, 10) || 50, 500);
  const { rows } = await query(`SELECT * FROM sales ORDER BY created_at DESC, id DESC LIMIT $1`, [limit]);
  res.json(rows);
}));

// GET /api/sales/:id  (con items)
router.get('/:id', ah(async (req, res) => {
  const { rows } = await query(`SELECT * FROM sales WHERE id = $1`, [req.params.id]);
  const sale = rows[0];
  if (!sale) return res.status(404).json({ error: 'Venta no encontrada' });
  const items = await query(`SELECT * FROM sale_items WHERE sale_id = $1`, [sale.id]);
  sale.items = items.rows;
  res.json(sale);
}));

// POST /api/sales
// { items: [{funko_id, quantity, unit_price?}], discount?, tax?, payment_method?, customer?, note? }
router.post('/', ah(async (req, res) => {
  const b = req.body || {};
  const items = Array.isArray(b.items) ? b.items : [];
  if (items.length === 0) {
    return res.status(400).json({ error: 'La venta debe tener al menos un producto' });
  }

  // Normaliza los ítems para la función de la BD.
  const payload = items.map((it) => ({
    funko_id: Number(it.funko_id),
    quantity: Number.parseInt(it.quantity, 10),
    unit_price: it.unit_price != null && it.unit_price !== '' ? String(it.unit_price) : null,
  }));

  let saleId;
  try {
    const { rows } = await query(
      `SELECT create_sale($1::jsonb, $2, $3, $4, $5, $6) AS sale_id`,
      [
        JSON.stringify(payload),
        Number(b.discount) || 0,
        Number(b.tax) || 0,
        b.payment_method || 'efectivo',
        b.customer || null,
        b.note || null,
      ]
    );
    saleId = rows[0].sale_id;
  } catch (err) {
    const mapped = mapDbError(err);
    const status =
      mapped.code === 'INSUFFICIENT_STOCK' ? 409 :
      mapped.code === 'NOT_FOUND' ? 404 :
      mapped.code === 'INVALID' ? 400 : 500;
    return res.status(status).json({ error: mapped.message });
  }

  const saleRes = await query(`SELECT * FROM sales WHERE id = $1`, [saleId]);
  const sale = saleRes.rows[0];
  const itemsRes = await query(`SELECT * FROM sale_items WHERE sale_id = $1`, [saleId]);
  sale.items = itemsRes.rows;

  await log({
    action: 'venta.crear',
    entity: 'venta',
    entity_id: saleId,
    message: `Venta #${saleId} por $${Number(sale.total).toFixed(2)} (${sale.items.length} líneas)`,
    meta: { total: sale.total, subtotal: sale.subtotal, discount: sale.discount, tax: sale.tax },
  });

  res.status(201).json(sale);
}));

module.exports = router;
