'use strict';

/**
 * Carga datos de ejemplo: figuras, entradas de stock y ventas históricas
 * para que el dashboard y las predicciones tengan con qué trabajar.
 *
 * Uso:  npm run seed
 */

require('dotenv').config();
const { query } = require('./db');
const { ensureSchema } = require('./schema');
const { applyMovement } = require('./inventory');
const { log } = require('./logger');

const funkos = [
  { name: 'Batman', series: 'DC Comics', number: '01', category: 'Heroes', cost: 6, price: 12, stock: 15, min_stock: 4 },
  { name: 'Spider-Man', series: 'Marvel', number: '03', category: 'Heroes', cost: 7, price: 14, stock: 20, min_stock: 5 },
  { name: 'Goku', series: 'Dragon Ball Z', number: '10', category: 'Anime', cost: 8, price: 18, stock: 12, min_stock: 4 },
  { name: 'Darth Vader', series: 'Star Wars', number: '01', category: 'Sci-Fi', cost: 9, price: 20, stock: 8, min_stock: 3 },
  { name: 'Baby Yoda (Grogu)', series: 'The Mandalorian', number: '368', category: 'Sci-Fi', cost: 8, price: 22, stock: 10, min_stock: 5 },
  { name: 'Harry Potter', series: 'Harry Potter', number: '01', category: 'Peliculas', cost: 6, price: 13, stock: 14, min_stock: 4 },
  { name: 'Pikachu', series: 'Pokemon', number: '353', category: 'Anime', cost: 10, price: 25, stock: 6, min_stock: 4 },
  { name: 'Iron Man', series: 'Marvel', number: '04', category: 'Heroes', cost: 7, price: 16, stock: 18, min_stock: 5 },
];

const rnd = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const methods = ['efectivo', 'tarjeta', 'transferencia'];

async function main() {
  await ensureSchema();

  console.log('Limpiando datos anteriores...');
  await query('TRUNCATE sale_items, sales, movements, logs RESTART IDENTITY CASCADE');
  await query('TRUNCATE funkos RESTART IDENTITY CASCADE');

  console.log('Sembrando figuras...');
  const ids = [];
  for (const f of funkos) {
    const { rows } = await query(
      `INSERT INTO funkos (name, series, number, category, cost, price, stock, min_stock)
       VALUES ($1,$2,$3,$4,$5,$6,0,$7) RETURNING id`,
      [f.name, f.series, f.number, f.category, f.cost, f.price, f.min_stock]
    );
    const id = rows[0].id;
    ids.push({ id, ...f });
    // Stock inicial + reposición amplia para simular ventas sin agotar.
    await applyMovement({ funko_id: id, type: 'entrada', quantity: f.stock + 400, unit_cost: f.cost, reason: 'Stock inicial (seed)' });
  }

  console.log('Generando ventas históricas de los últimos 45 días...');
  for (let d = 45; d >= 0; d--) {
    const salesToday = rnd(1, 5);
    for (let s = 0; s < salesToday; s++) {
      const hours = rnd(0, 20);
      const nLines = rnd(1, 3);
      const chosen = [];
      let subtotal = 0;
      for (let l = 0; l < nLines; l++) {
        const f = ids[rnd(0, ids.length - 1)];
        const qty = rnd(1, 2);
        const line = Math.round(f.price * qty * 100) / 100;
        subtotal += line;
        chosen.push({ f, qty, line });
      }
      subtotal = Math.round(subtotal * 100) / 100;

      const { rows } = await query(
        `INSERT INTO sales (subtotal, discount, tax, total, payment_method, created_at)
         VALUES ($1,0,0,$1,$2, now() - ($3 || ' days')::interval - ($4 || ' hours')::interval)
         RETURNING id`,
        [subtotal, methods[rnd(0, methods.length - 1)], String(d), String(hours)]
      );
      const saleId = rows[0].id;

      for (const c of chosen) {
        await query(
          `INSERT INTO sale_items (sale_id, funko_id, name, quantity, unit_price, unit_cost, subtotal)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [saleId, c.f.id, c.f.name, c.qty, c.f.price, c.f.cost, c.line]
        );
        await query(`UPDATE funkos SET stock = stock - $1 WHERE id = $2`, [c.qty, c.f.id]);
      }
    }
  }

  await log({ action: 'seed', message: 'Datos de ejemplo cargados' });
  console.log('Listo. Ejecuta "npm start" y abre http://localhost:3000');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Error en seed:', err.message);
    process.exit(1);
  });
