'use strict';

// Punto de entrada para Vercel (Serverless Function).
// Reutiliza la misma app Express que en desarrollo local.
require('dotenv').config();

const app = require('../src/app');

module.exports = app;
