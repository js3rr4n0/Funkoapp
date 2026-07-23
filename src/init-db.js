'use strict';

// Crea las tablas y funciones en la base de datos. Uso: npm run db:init
require('dotenv').config();

const { ensureSchema } = require('./schema');

ensureSchema()
  .then(() => {
    console.log('Esquema (tablas + funciones) creado/verificado correctamente.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Error creando el esquema:', err.message);
    process.exit(1);
  });
