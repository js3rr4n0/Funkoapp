'use strict';

const { neon } = require('@neondatabase/serverless');

// Driver serverless de Neon sobre HTTP (usa fetch/HTTPS). Ideal para Vercel
// y para entornos donde el puerto 5432 (TCP directo) está bloqueado.
//
// La conexión se crea de forma PEREZOSA: si DATABASE_URL no está definida,
// no queremos que el módulo lance al importarse (eso tumbaría toda la función
// serverless). En su lugar, fallamos con un mensaje claro en la primera query.
let _sql = null;

function getSql() {
  if (!_sql) {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL no está configurada. Añádela en las variables de entorno.');
    }
    _sql = neon(process.env.DATABASE_URL);
  }
  return _sql;
}

/**
 * Ejecuta una consulta parametrizada ($1, $2, ...).
 * Devuelve { rows } para mantener compatibilidad con el estilo de `pg`.
 * NOTA: el driver HTTP admite UNA sola sentencia por llamada.
 */
async function query(text, params = []) {
  const rows = await getSql().query(text, params);
  return { rows, rowCount: rows.length };
}

module.exports = { getSql, query };
