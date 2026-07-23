'use strict';

const { query } = require('./db');

/**
 * Registra un evento en el log de actividad (tabla logs) y en la consola.
 * Es "fire-and-forget": no bloquea la operación principal si falla la escritura.
 *
 * @param {Object} entry
 * @param {string} entry.action      - Acción realizada, ej. "venta.crear"
 * @param {string} [entry.level]     - info | warn | error
 * @param {string} [entry.entity]    - Entidad afectada, ej. "funko", "venta"
 * @param {number} [entry.entity_id] - ID de la entidad afectada
 * @param {string} [entry.message]   - Mensaje legible
 * @param {Object} [entry.meta]      - Datos adicionales (se guardan como JSONB)
 * @returns {Promise<void>}
 */
async function log(entry) {
  const record = {
    level: entry.level || 'info',
    action: entry.action,
    entity: entry.entity || null,
    entity_id: entry.entity_id != null ? entry.entity_id : null,
    message: entry.message || null,
    meta: entry.meta != null ? JSON.stringify(entry.meta) : null,
  };

  const line = `[${record.level.toUpperCase()}] ${record.action}` +
    (record.entity ? ` (${record.entity}${record.entity_id ? '#' + record.entity_id : ''})` : '') +
    (record.message ? ` - ${record.message}` : '');
  if (record.level === 'error') console.error(line);
  else if (record.level === 'warn') console.warn(line);
  else console.log(line);

  try {
    await query(
      `INSERT INTO logs (level, action, entity, entity_id, message, meta)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [record.level, record.action, record.entity, record.entity_id, record.message, record.meta]
    );
  } catch (err) {
    console.error('[logger] no se pudo escribir en la tabla logs:', err.message);
  }
}

module.exports = { log };
