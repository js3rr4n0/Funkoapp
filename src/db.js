'use strict';

const { neon } = require('@neondatabase/serverless');

if (!process.env.DATABASE_URL) {
  console.warn('[db] ADVERTENCIA: DATABASE_URL no está definida. Configúrala en .env o en Vercel.');
}

// Driver serverless de Neon sobre HTTP (usa fetch/HTTPS). Ideal para Vercel
// y para entornos donde el puerto 5432 (TCP directo) está bloqueado.
const sql = neon(process.env.DATABASE_URL);

/**
 * Ejecuta una consulta parametrizada ($1, $2, ...).
 * Devuelve { rows } para mantener compatibilidad con el estilo de `pg`.
 * NOTA: el driver HTTP admite UNA sola sentencia por llamada.
 */
async function query(text, params = []) {
  const rows = await sql.query(text, params);
  return { rows, rowCount: rows.length };
}

module.exports = { sql, query };
