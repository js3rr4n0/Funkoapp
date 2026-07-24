'use strict';

const path = require('path');
const express = require('express');
const { ensureSchema } = require('./schema');
const { query } = require('./db');
const { log } = require('./logger');

const app = express();
app.use(express.json({ limit: '8mb' }));

// Health / diagnóstico. Va ANTES del middleware de esquema para poder
// diagnosticar problemas de configuración sin depender de la base de datos.
app.get('/api/health', async (req, res) => {
  const info = {
    ok: true,
    time: new Date().toISOString(),
    has_database_url: Boolean(process.env.DATABASE_URL),
    has_gemini_key: Boolean(process.env.GEMINI_API_KEY),
    gemini_model: process.env.GEMINI_MODEL || 'gemini-flash-latest',
    db: 'desconocido',
  };
  try {
    await query('SELECT 1');
    info.db = 'conectada';
  } catch (err) {
    info.ok = false;
    info.db = 'error';
    info.db_error = err.message;
  }
  res.status(info.ok ? 200 : 500).json(info);
});

// Asegura que el esquema exista (idempotente y cacheado) antes de atender /api.
app.use('/api', (req, res, next) => {
  ensureSchema().then(() => next()).catch(next);
});

// Rutas del API
app.use('/api/funkos', require('./routes/funkos'));
app.use('/api/movements', require('./routes/movements'));
app.use('/api/sales', require('./routes/sales'));
app.use('/api/logs', require('./routes/logs'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/stats', require('./routes/stats'));
app.use('/api/export', require('./routes/export'));

// Frontend estático (para desarrollo local; en Vercel lo sirve la plataforma).
app.use(express.static(path.join(__dirname, '..', 'public')));

// Manejador de errores genérico
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  log({ action: 'server.error', level: 'error', message: err.message, meta: { path: req.path } });
  res.status(500).json({ error: err.message || 'Error interno del servidor' });
});

module.exports = app;
