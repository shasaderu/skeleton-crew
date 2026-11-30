'use strict';
const http = require('node:http');
const { createHandler } = require('./lib/handler');

const port = Number(process.env.PORT) || 3001;
http.createServer(createHandler()).listen(port, () => {
  console.log(`Skeleton Crew Daily Digest on http://localhost:${port}`);
});
