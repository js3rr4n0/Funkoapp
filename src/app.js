'use strict';

const path = require('path');
const express = require('express');
const { ensureSchema } = require('./schema');
const { log } = require('./logger');

const app = express();
app.use(express.json({ limit: '1mb' }));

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

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// Frontend estático (para desarrollo local; en Vercel lo sirve la plataforma).
app.use(express.static(path.join(__dirname, '..', 'public')));

// Manejador de errores genérico
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  log({ action: 'server.error', level: 'error', message: err.message, meta: { path: req.path } });
  res.status(500).json({ error: err.message || 'Error interno del servidor' });
});

module.exports = app;
