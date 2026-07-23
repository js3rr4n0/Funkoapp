'use strict';

/** Envuelve un handler async para que los errores lleguen al middleware de errores. */
module.exports = function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
};
