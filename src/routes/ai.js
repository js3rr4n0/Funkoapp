'use strict';

const express = require('express');
const { estimatePrice, identifyFunko, PRICE_MIN, PRICE_MAX, DEFAULT_MODEL, modelChain } = require('../gemini');
const { log } = require('../logger');

const router = express.Router();

// GET /api/ai/config  -> info para la interfaz
router.get('/config', (req, res) => {
  res.json({
    has_server_key: Boolean(process.env.GEMINI_API_KEY),
    model: DEFAULT_MODEL,
    models: modelChain(),
    price_min: PRICE_MIN,
    price_max: PRICE_MAX,
  });
});

// POST /api/ai/price   { name, series?, number?, category?, description?, apiKey?, model? }
router.post('/price', async (req, res) => {
  const b = req.body || {};
  if (!b.name || !String(b.name).trim()) {
    return res.status(400).json({ error: 'El nombre del Funko es obligatorio para estimar el precio' });
  }

  try {
    const result = await estimatePrice(
      {
        name: b.name,
        series: b.series,
        number: b.number,
        category: b.category,
        description: b.description,
      },
      { apiKey: b.apiKey, model: b.model }
    );

    await log({
      action: 'ai.estimar_precio',
      entity: 'funko',
      message: `Gemini estimó $${result.price} para "${b.name}" (${result.confidence})`,
      meta: { model: result.model, price: result.price, confidence: result.confidence },
    });

    res.json(result);
  } catch (err) {
    const status =
      err.code === 'NO_API_KEY' ? 400 :
      err.code === 'API_ERROR' ? (err.status || 502) :
      err.code === 'ALL_MODELS_FAILED' ? 503 :
      err.code === 'NETWORK' ? 502 : 500;
    await log({ action: 'ai.estimar_precio', level: 'error', message: err.message, meta: { name: b.name } });
    res.status(status).json({ error: err.message });
  }
});

// POST /api/ai/identify   { name?, series?, number?, category?, description?, image?, apiKey?, model? }
// Identifica personaje, franquicia/origen, categoría, número y precio (desde texto y/o foto).
router.post('/identify', async (req, res) => {
  const b = req.body || {};
  const image = parseImage(b.image);
  const hasText = (b.name && String(b.name).trim()) || (b.description && String(b.description).trim());
  if (!hasText && !image) {
    return res.status(400).json({ error: 'Escribe al menos el nombre/descripción, o toma una foto de la figura' });
  }

  try {
    const result = await identifyFunko(
      { name: b.name, series: b.series, number: b.number, category: b.category, description: b.description },
      { apiKey: b.apiKey, model: b.model, image }
    );

    await log({
      action: 'ai.identificar',
      entity: 'funko',
      message: `Gemini identificó "${result.name}" (${result.series}) ~ $${result.price}`,
      meta: { model: result.model, name: result.name, series: result.series, category: result.category, price: result.price },
    });

    res.json(result);
  } catch (err) {
    const status =
      err.code === 'NO_API_KEY' ? 400 :
      err.code === 'API_ERROR' ? (err.status || 502) :
      err.code === 'ALL_MODELS_FAILED' ? 503 :
      err.code === 'NETWORK' ? 502 : 500;
    await log({ action: 'ai.identificar', level: 'error', message: err.message, meta: { name: b.name } });
    res.status(status).json({ error: err.message });
  }
});

/** Convierte un data URI (data:image/jpeg;base64,...) en { data, mimeType }. */
function parseImage(value) {
  if (!value || typeof value !== 'string') return null;
  const m = value.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (m) return { mimeType: m[1], data: m[2] };
  // Si viene solo base64 sin encabezado, asumimos JPEG.
  if (/^[A-Za-z0-9+/=\s]+$/.test(value) && value.length > 100) {
    return { mimeType: 'image/jpeg', data: value.replace(/\s+/g, '') };
  }
  return null;
}

module.exports = router;
