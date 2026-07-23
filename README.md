# 🎁 FunkoApp POS

Sistema de punto de venta (POS) para tienda de **Funko Pop**, con:

- **Punto de venta**: carrito, cobro, descuentos/impuestos y métodos de pago.
- **Inventario**: alta/edición/baja de figuras (nombre, serie, número, categoría, código de barras, costo, precio, stock, stock mínimo).
- **Entradas y salidas**: registro de movimientos de stock (entrada, salida, ajuste, venta) con historial completo.
- **Log de actividad**: cada acción (ventas, movimientos, altas, estimaciones de IA, errores) queda registrada.
- **Identificación con Gemini**: a partir del nombre, Google Gemini identifica **personaje, franquicia/origen, categoría, número** y **estima el precio de mercado** (rango configurable, por defecto **$5–$25**).
- **Ventas y predicciones**: pronóstico de ingresos (media móvil + regresión lineal), top de más vendidos y **recomendación de reabastecimiento** por figura con riesgo de quiebre de stock.

## 🧱 Tecnología

- **Backend**: Node.js + Express (API REST).
- **Base de datos**: PostgreSQL (Neon) mediante el driver serverless `@neondatabase/serverless` (HTTP/fetch).
- **Frontend**: SPA en HTML/CSS/JavaScript sin dependencias ni build.
- **IA**: Google Gemini (`gemini-flash-latest` por defecto).
- **Operaciones atómicas** (ventas y movimientos) resueltas con funciones almacenadas en Postgres.

## 🚀 Ejecutar en local

1. Instala dependencias:
   ```bash
   npm install
   ```
2. Crea un archivo `.env` (copia `.env.example`) con tus valores:
   ```
   DATABASE_URL=postgresql://usuario:password@host/db?sslmode=require
   GEMINI_API_KEY=tu_api_key
   GEMINI_MODEL=gemini-flash-latest
   PRICE_MIN=5
   PRICE_MAX=25
   ```
3. Crea las tablas y funciones:
   ```bash
   npm run db:init
   ```
4. (Opcional) Carga datos de ejemplo:
   ```bash
   npm run seed
   ```
5. Arranca el servidor:
   ```bash
   npm start
   ```
   Abre <http://localhost:3000>.

## ☁️ Desplegar en Vercel

El proyecto ya está preparado para Vercel:

- `api/index.js` expone la app Express como Serverless Function.
- `public/` se sirve como estático.
- `vercel.json` redirige `/api/*` a la función.

Pasos:

1. Sube el repositorio a GitHub (ya está en la rama de trabajo).
2. En [vercel.com](https://vercel.com) → **Add New Project** → importa el repo.
3. En **Settings → Environment Variables** agrega:
   - `DATABASE_URL` (la cadena de conexión de Neon)
   - `GEMINI_API_KEY`
   - `GEMINI_MODEL` = `gemini-flash-latest`
   - `PRICE_MIN` = `5`
   - `PRICE_MAX` = `25`
4. Deploy. La primera petición crea el esquema automáticamente. Si prefieres,
   ejecuta `npm run db:init` y `npm run seed` una vez en local apuntando a la
   misma base de datos.

> **Nota de seguridad:** nunca subas el archivo `.env` al repositorio (está en `.gitignore`).
> Las credenciales van únicamente en variables de entorno.

## 📡 API principal

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/api/funkos?q=` | Listar/buscar figuras |
| POST | `/api/funkos` | Crear figura (stock inicial como entrada) |
| PUT | `/api/funkos/:id` | Editar datos (no el stock) |
| DELETE | `/api/funkos/:id` | Baja lógica |
| GET/POST | `/api/movements` | Historial / registrar entrada, salida o ajuste |
| GET/POST | `/api/sales` | Historial / crear venta (atómica) |
| GET | `/api/logs` | Log de actividad |
| POST | `/api/ai/identify` | Identificar personaje, origen, categoría, número y precio |
| POST | `/api/ai/price` | Solo estimar precio |
| GET | `/api/stats/dashboard` | Métricas del panel |
| GET | `/api/stats/forecast` | Pronóstico de ingresos |
| GET | `/api/stats/demand` | Demanda y reabastecimiento por figura |
| GET | `/api/stats/top-sellers` | Más vendidos |
