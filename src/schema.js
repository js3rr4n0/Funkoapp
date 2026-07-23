'use strict';

const { query } = require('./db');

// El driver HTTP de Neon ejecuta UNA sentencia por llamada, por eso el esquema
// se define como un arreglo de sentencias que se ejecutan en orden.
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS funkos (
    id          SERIAL PRIMARY KEY,
    name        TEXT NOT NULL,
    series      TEXT,
    number      TEXT,
    barcode     TEXT,
    category    TEXT,
    cost        NUMERIC(10,2) NOT NULL DEFAULT 0,
    price       NUMERIC(10,2) NOT NULL DEFAULT 0,
    stock       INTEGER NOT NULL DEFAULT 0,
    min_stock   INTEGER NOT NULL DEFAULT 0,
    image_url   TEXT,
    active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS movements (
    id          SERIAL PRIMARY KEY,
    funko_id    INTEGER NOT NULL REFERENCES funkos(id) ON DELETE CASCADE,
    type        TEXT NOT NULL,
    quantity    INTEGER NOT NULL,
    stock_after INTEGER NOT NULL,
    unit_cost   NUMERIC(10,2),
    reason      TEXT,
    reference   TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS sales (
    id             SERIAL PRIMARY KEY,
    subtotal       NUMERIC(10,2) NOT NULL DEFAULT 0,
    discount       NUMERIC(10,2) NOT NULL DEFAULT 0,
    tax            NUMERIC(10,2) NOT NULL DEFAULT 0,
    total          NUMERIC(10,2) NOT NULL DEFAULT 0,
    payment_method TEXT,
    customer       TEXT,
    note           TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS sale_items (
    id         SERIAL PRIMARY KEY,
    sale_id    INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    funko_id   INTEGER,
    name       TEXT NOT NULL,
    quantity   INTEGER NOT NULL,
    unit_price NUMERIC(10,2) NOT NULL,
    unit_cost  NUMERIC(10,2) NOT NULL DEFAULT 0,
    subtotal   NUMERIC(10,2) NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS logs (
    id         SERIAL PRIMARY KEY,
    level      TEXT NOT NULL DEFAULT 'info',
    action     TEXT NOT NULL,
    entity     TEXT,
    entity_id  INTEGER,
    message    TEXT,
    meta       JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_movements_funko ON movements(funko_id)`,
  `CREATE INDEX IF NOT EXISTS idx_movements_created ON movements(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sale_items_funko ON sale_items(funko_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_created ON logs(created_at)`,

  // ---- Función atómica: aplicar un movimiento de stock ----
  // type: entrada | salida | ajuste | venta
  // Para ajuste, p_quantity es el nuevo stock absoluto.
  `CREATE OR REPLACE FUNCTION apply_movement(
      p_funko_id INTEGER,
      p_type     TEXT,
      p_quantity INTEGER,
      p_unit_cost NUMERIC,
      p_reason   TEXT,
      p_reference TEXT
   ) RETURNS INTEGER AS $$
   DECLARE
      v_stock INTEGER;
      v_name  TEXT;
      v_after INTEGER;
      v_recorded INTEGER;
   BEGIN
      SELECT stock, name INTO v_stock, v_name FROM funkos WHERE id = p_funko_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: figura % inexistente', p_funko_id; END IF;

      v_recorded := p_quantity;
      IF p_type = 'entrada' THEN
         IF p_quantity <= 0 THEN RAISE EXCEPTION 'INVALID: la cantidad de entrada debe ser mayor a 0'; END IF;
         v_after := v_stock + p_quantity;
      ELSIF p_type IN ('salida','venta') THEN
         IF p_quantity <= 0 THEN RAISE EXCEPTION 'INVALID: la cantidad debe ser mayor a 0'; END IF;
         IF p_quantity > v_stock THEN RAISE EXCEPTION 'INSUFFICIENT_STOCK: stock insuficiente para "%". Disponible: %', v_name, v_stock; END IF;
         v_after := v_stock - p_quantity;
      ELSIF p_type = 'ajuste' THEN
         IF p_quantity < 0 THEN RAISE EXCEPTION 'INVALID: el stock ajustado no puede ser negativo'; END IF;
         v_recorded := ABS(p_quantity - v_stock);
         v_after := p_quantity;
      ELSE
         RAISE EXCEPTION 'INVALID: tipo de movimiento no válido: %', p_type;
      END IF;

      INSERT INTO movements (funko_id, type, quantity, stock_after, unit_cost, reason, reference)
      VALUES (p_funko_id, p_type, v_recorded, v_after, p_unit_cost, p_reason, p_reference);

      UPDATE funkos SET stock = v_after, updated_at = now() WHERE id = p_funko_id;

      RETURN v_after;
   END;
   $$ LANGUAGE plpgsql`,

  // ---- Función atómica: crear una venta completa ----
  `CREATE OR REPLACE FUNCTION create_sale(
      p_items    JSONB,
      p_discount NUMERIC,
      p_tax      NUMERIC,
      p_method   TEXT,
      p_customer TEXT,
      p_note     TEXT
   ) RETURNS INTEGER AS $$
   DECLARE
      v_sale_id  INTEGER;
      v_item     JSONB;
      v_funko    funkos%ROWTYPE;
      v_qty      INTEGER;
      v_price    NUMERIC;
      v_subtotal NUMERIC := 0;
   BEGIN
      IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
         RAISE EXCEPTION 'INVALID: la venta debe tener al menos un producto';
      END IF;

      -- Validación + bloqueo de filas + cálculo del subtotal.
      FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
         SELECT * INTO v_funko FROM funkos WHERE id = (v_item->>'funko_id')::int FOR UPDATE;
         IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: figura % inexistente', v_item->>'funko_id'; END IF;
         v_qty := (v_item->>'quantity')::int;
         IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'INVALID: cantidad inválida para "%"', v_funko.name; END IF;
         IF v_qty > v_funko.stock THEN RAISE EXCEPTION 'INSUFFICIENT_STOCK: stock insuficiente para "%". Disponible: %', v_funko.name, v_funko.stock; END IF;
         v_price := COALESCE(NULLIF(v_item->>'unit_price','')::numeric, v_funko.price);
         v_subtotal := v_subtotal + v_price * v_qty;
      END LOOP;

      INSERT INTO sales (subtotal, discount, tax, total, payment_method, customer, note)
      VALUES (v_subtotal, COALESCE(p_discount,0), COALESCE(p_tax,0),
              v_subtotal - COALESCE(p_discount,0) + COALESCE(p_tax,0), p_method, p_customer, p_note)
      RETURNING id INTO v_sale_id;

      -- Inserción de líneas + descuento de stock + movimientos.
      FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
         SELECT * INTO v_funko FROM funkos WHERE id = (v_item->>'funko_id')::int FOR UPDATE;
         v_qty := (v_item->>'quantity')::int;
         v_price := COALESCE(NULLIF(v_item->>'unit_price','')::numeric, v_funko.price);

         INSERT INTO sale_items (sale_id, funko_id, name, quantity, unit_price, unit_cost, subtotal)
         VALUES (v_sale_id, v_funko.id, v_funko.name, v_qty, v_price, v_funko.cost, v_price * v_qty);

         UPDATE funkos SET stock = stock - v_qty, updated_at = now() WHERE id = v_funko.id;

         INSERT INTO movements (funko_id, type, quantity, stock_after, unit_cost, reason, reference)
         VALUES (v_funko.id, 'venta', v_qty, v_funko.stock - v_qty, v_funko.cost, 'Venta', 'venta#' || v_sale_id);
      END LOOP;

      RETURN v_sale_id;
   END;
   $$ LANGUAGE plpgsql`,
];

let ensurePromise = null;

/** Crea tablas y funciones si no existen. Idempotente y cacheado por proceso. */
function ensureSchema() {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      for (const stmt of STATEMENTS) {
        await query(stmt);
      }
    })().catch((err) => {
      ensurePromise = null; // permite reintentar
      throw err;
    });
  }
  return ensurePromise;
}

module.exports = { ensureSchema, STATEMENTS };
