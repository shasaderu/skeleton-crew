'use strict';
// Vercel function entry: same handler as server.js.
const { createHandler } = require('../lib/handler');

module.exports = createHandler();
