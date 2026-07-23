'use strict';

/**
 * Integración con Google Gemini para:
 *   1. Identificar los datos de un Funko Pop (personaje, franquicia/origen, categoría, número).
 *   2. Estimar su precio de mercado dentro de un rango configurable.
 *
 * Usa la REST API de Generative Language:
 *   POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key=API_KEY
 *
 * La API key se toma de (en orden): el argumento apiKey -> process.env.GEMINI_API_KEY.
 */

const PRICE_MIN = Number(process.env.PRICE_MIN || 5);
const PRICE_MAX = Number(process.env.PRICE_MAX || 25);

// Cadena de modelos con FALLBACK, ordenada del más básico (más cuota gratis)
// al más avanzado (último recurso). Si un modelo se agota (429) o falla,
// se prueba el siguiente automáticamente.
// Se puede sobreescribir con la variable de entorno GEMINI_MODELS (separados por coma).
const DEFAULT_MODELS = [
  'gemini-flash-lite-latest',   // básico y disponible (alias "lite" más reciente)
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-2.0-flash-lite',
  'gemini-3.5-flash',
  'gemini-flash-latest',        // el más avanzado: último recurso
];

function modelChain() {
  // Solo GEMINI_MODELS (plural, separado por comas) personaliza la cadena.
  // GEMINI_MODEL (singular) se ignora a propósito para no anular el fallback.
  const fromEnv = (process.env.GEMINI_MODELS || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  const chain = fromEnv.length ? fromEnv : DEFAULT_MODELS.slice();
  // Elimina duplicados conservando el orden.
  return [...new Set(chain)];
}

// El modelo "por defecto" mostrado es el primero de la cadena (el más básico).
const DEFAULT_MODEL = modelChain()[0];

function clampPrice(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(PRICE_MAX, Math.max(PRICE_MIN, Math.round(n * 100) / 100));
}

// Un solo intento contra un modelo concreto. Lanza error con .status en fallo HTTP.
async function attemptGemini(prompt, { key, model, image }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;

  const parts = [{ text: prompt }];
  if (image && image.data) {
    parts.push({ inlineData: { mimeType: image.mimeType || 'image/jpeg', data: image.data } });
  }

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
  };

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    const e = new Error(`No se pudo conectar con la API de Gemini: ${err.message}`);
    e.code = 'NETWORK';
    throw e;
  }

  const rawText = await response.text();

  if (!response.ok) {
    let msg = `error ${response.status}`;
    try {
      const parsed = JSON.parse(rawText);
      if (parsed.error && parsed.error.message) msg += `: ${parsed.error.message}`;
    } catch (_) { /* ignore */ }
    const e = new Error(msg);
    e.code = 'API_ERROR';
    e.status = response.status;
    throw e;
  }

  let data;
  try { data = JSON.parse(rawText); } catch (_) { throw new Error('Respuesta de Gemini no es JSON válido.'); }

  const textPart =
    data && data.candidates && data.candidates[0] && data.candidates[0].content &&
    data.candidates[0].content.parts && data.candidates[0].content.parts[0] &&
    data.candidates[0].content.parts[0].text;

  if (!textPart) throw new Error('Gemini no devolvió contenido utilizable.');

  let result;
  try {
    result = JSON.parse(textPart);
  } catch (_) {
    const match = textPart.match(/\{[\s\S]*\}/);
    if (match) result = JSON.parse(match[0]);
    else throw new Error('No se pudo interpretar la respuesta JSON de Gemini.');
  }

  return { result, raw: textPart, model };
}

// ¿El error justifica probar el siguiente modelo de la cadena?
function isRetriable(err) {
  const s = err && err.status;
  return s === 429 || s === 503 || s === 500 || s === 404;
}

/**
 * Llama a Gemini recorriendo la cadena de modelos hasta que uno responda.
 * Si se pasa un modelo explícito en opts.model, solo se usa ese.
 * @param {string} prompt
 * @param {Object} [opts]
 * @param {string} [opts.apiKey]
 * @param {string} [opts.model]  - fuerza un modelo único (sin fallback)
 * @param {{data:string, mimeType:string}} [opts.image]
 */
async function callGemini(prompt, { apiKey, model, image } = {}) {
  const key = apiKey || process.env.GEMINI_API_KEY;
  if (!key) {
    const err = new Error('Falta la API key de Gemini. Configura GEMINI_API_KEY o envíala desde la interfaz.');
    err.code = 'NO_API_KEY';
    throw err;
  }

  const models = model ? [model] : modelChain();
  let lastErr = null;

  for (const m of models) {
    try {
      const out = await attemptGemini(prompt, { key, model: m, image });
      out.attempts = models.indexOf(m) + 1;
      return out;
    } catch (err) {
      lastErr = err;
      if (err.code === 'NO_API_KEY') throw err;
      if (!isRetriable(err)) throw err; // error definitivo (ej. 400): no seguir probando
      console.warn(`[gemini] modelo "${m}" falló (${err.message}). Probando el siguiente...`);
      // continúa con el siguiente modelo de la cadena
    }
  }

  // Se agotaron todos los modelos.
  const e = new Error(
    `Todos los modelos de Gemini están ocupados o agotados en este momento (${lastErr ? lastErr.message : 'sin respuesta'}). Intenta de nuevo en un minuto.`
  );
  e.code = 'ALL_MODELS_FAILED';
  e.status = lastErr && lastErr.status;
  throw e;
}

function descriptorOf(funko) {
  return [
    funko.name ? `Nombre / texto: ${funko.name}` : null,
    funko.series ? `Serie/Franquicia: ${funko.series}` : null,
    funko.number ? `Número Funko Pop: ${funko.number}` : null,
    funko.category ? `Categoría: ${funko.category}` : null,
    funko.description ? `Detalles: ${funko.description}` : null,
  ].filter(Boolean).join('\n');
}

/**
 * Estima SOLO el precio de mercado de un Funko.
 * @returns {Promise<{price, currency, confidence, reasoning, raw, model}>}
 */
async function estimatePrice(funko, options = {}) {
  const prompt = `Eres un experto tasador de figuras Funko Pop en el mercado de coleccionistas.
Estima el precio de venta al público (en USD) de la siguiente figura basándote en el precio real de mercado (eBay, tiendas de coleccionismo, PopPriceGuide y similares).

${descriptorOf(funko)}

Reglas estrictas:
- El precio debe estar OBLIGATORIAMENTE entre $${PRICE_MIN} y $${PRICE_MAX} USD. Si el valor real de mercado es mayor o menor, ajústalo al límite más cercano dentro de ese rango.
- Considera rareza, exclusividad (Chase, exclusivos de tienda, vaulted) y estado nuevo en caja.
- Responde ÚNICAMENTE con un objeto JSON válido, sin texto adicional ni markdown.

Formato JSON:
{
  "price": <número entre ${PRICE_MIN} y ${PRICE_MAX}>,
  "currency": "USD",
  "confidence": "alta" | "media" | "baja",
  "reasoning": "<explicación breve en español, máximo 240 caracteres>"
}`;

  const { result, raw, model } = await callGemini(prompt, options);
  const price = clampPrice(result.price);
  if (price == null) throw new Error('Gemini no devolvió un precio numérico válido.');

  return {
    price,
    currency: result.currency || 'USD',
    confidence: result.confidence || 'media',
    reasoning: result.reasoning || '',
    model,
    raw,
  };
}

/**
 * Identifica los datos de un Funko a partir de lo que el usuario haya escrito
 * (al menos un nombre o descripción) y además estima el precio.
 *
 * @returns {Promise<{name, character, series, category, number, price, currency, confidence, reasoning, raw, model}>}
 */
async function identifyFunko(funko, options = {}) {
  const hasImage = Boolean(options.image && options.image.data);
  const prompt = `Eres un experto en figuras Funko Pop. ${hasImage
    ? 'Se adjunta una FOTO de la figura: básate PRINCIPALMENTE en la imagen para identificarla (personaje, franquicia, número visible en la caja, etc.).'
    : 'A partir de la información parcial que te doy, IDENTIFICA la figura y complétala.'}

Información disponible:
${descriptorOf(funko) || '(sin texto, usa la imagen)'}

Debes deducir e informar:
- El personaje / nombre oficial de la figura.
- La franquicia u origen (serie, película, videojuego, anime, etc.) de dónde proviene el personaje.
- La categoría general (por ejemplo: Heroes, Anime, Sci-Fi, Películas, Videojuegos, Música, Deportes, TV, Animación).
- El número del Funko Pop dentro de su línea, si lo conoces (si no, deja "").
- El precio estimado de mercado en USD.

Reglas estrictas:
- El precio debe estar OBLIGATORIAMENTE entre $${PRICE_MIN} y $${PRICE_MAX} USD (ajústalo al límite más cercano si el real cae fuera).
- Si no estás seguro de un campo, haz tu mejor estimación y refléjalo en "confidence".
- Responde ÚNICAMENTE con un objeto JSON válido, sin texto adicional ni markdown.

Formato JSON:
{
  "name": "<nombre/personaje oficial>",
  "series": "<franquicia u origen>",
  "category": "<categoría>",
  "number": "<número o cadena vacía>",
  "price": <número entre ${PRICE_MIN} y ${PRICE_MAX}>,
  "currency": "USD",
  "confidence": "alta" | "media" | "baja",
  "reasoning": "<explicación breve en español, máximo 240 caracteres>"
}`;

  const { result, raw, model } = await callGemini(prompt, options);
  const price = clampPrice(result.price);

  return {
    name: result.name || funko.name || '',
    character: result.name || funko.name || '',
    series: result.series || funko.series || '',
    category: result.category || funko.category || '',
    number: result.number != null ? String(result.number) : (funko.number || ''),
    price: price != null ? price : null,
    currency: result.currency || 'USD',
    confidence: result.confidence || 'media',
    reasoning: result.reasoning || '',
    model,
    raw,
  };
}

module.exports = { estimatePrice, identifyFunko, clampPrice, modelChain, DEFAULT_MODEL, DEFAULT_MODELS, PRICE_MIN, PRICE_MAX };
