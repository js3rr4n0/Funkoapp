'use strict';

const express = require('express');
const { query } = require('../db');
const { log } = require('../logger');
const { createZip } = require('../zip');
const ah = require('../async-handler');

const router = express.Router();

const ACCENTS = new RegExp('[\\u0300-\\u036f]', 'g');
/** Convierte un nombre en un nombre de archivo seguro. */
function safeName(s) {
  return String(s || 'figura')
    .normalize('NFD').replace(ACCENTS, '')
    .replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '_')
    .slice(0, 40) || 'figura';
}

function extFromMime(mime) {
  if (!mime) return 'jpg';
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  return 'jpg';
}

// GET /api/export/images.zip  -> descarga todas las fotos en un ZIP
router.get('/images.zip', ah(async (req, res) => {
  const { rows: funkos } = await query(
    `SELECT id, name, image_url FROM funkos
     WHERE active = TRUE AND image_url IS NOT NULL AND image_url <> ''
     ORDER BY name ASC`
  );

  const files = [];
  const usedNames = new Set();

  for (const f of funkos) {
    const url = f.image_url;
    let buffer = null;
    let ext = 'jpg';

    const dataMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(url);
    if (dataMatch) {
      ext = extFromMime(dataMatch[1]);
      buffer = Buffer.from(dataMatch[2], 'base64');
    } else if (/^https?:\/\//i.test(url)) {
      // Intenta descargar imágenes por URL (timeout corto); si falla, se omite.
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 8000);
        const r = await fetch(url, { signal: ctrl.signal });
        clearTimeout(t);
        if (r.ok) {
          ext = extFromMime(r.headers.get('content-type'));
          buffer = Buffer.from(await r.arrayBuffer());
        }
      } catch (_) { /* omitir */ }
    }

    if (!buffer || !buffer.length) continue;

    const base = `${f.id}-${safeName(f.name)}`;
    let name = `${base}.${ext}`;
    let n = 2;
    while (usedNames.has(name)) { name = `${base}-${n++}.${ext}`; }
    usedNames.add(name);

    files.push({ name, data: buffer });
  }

  if (!files.length) {
    return res.status(404).json({ error: 'No hay figuras con foto para exportar' });
  }

  const zip = createZip(files);
  await log({ action: 'export.imagenes', message: `Exportadas ${files.length} imágenes en ZIP` });

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="funkos-imagenes-${new Date().toISOString().slice(0, 10)}.zip"`);
  res.setHeader('Content-Length', zip.length);
  res.end(zip);
}));

module.exports = router;
