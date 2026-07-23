'use strict';

require('dotenv').config();

const app = require('./src/app');
const { ensureSchema } = require('./src/schema');
const { log } = require('./src/logger');

const PORT = process.env.PORT || 3000;

ensureSchema()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`\n  FunkoApp POS corriendo en  http://localhost:${PORT}\n`);
      log({ action: 'server.start', message: `Servidor iniciado en puerto ${PORT}` });
    });
  })
  .catch((err) => {
    console.error('No se pudo inicializar la base de datos:', err.message);
    process.exit(1);
  });
