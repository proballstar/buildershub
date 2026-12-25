const express = require('express');
const path = require('path');
const fs = require('fs');
const { createDb } = require('./db');
const { seed } = require('./seed');
const { createApi } = require('./api');

// Demo mode fills an empty database with sample people and lets visitors step into
// their accounts. Leave DEMO unset for real use.
function createApp(dbFile, { demo = process.env.DEMO === '1' } = {}) {
  const db = createDb(dbFile);
  const empty = db.prepare('SELECT COUNT(*) c FROM users').get().c === 0;
  if (demo && (empty || process.env.RESEED === '1')) seed(db);

  const app = express();
  // Behind a host's proxy, use the visitor's address rather than the proxy's.
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
  app.disable('x-powered-by');
  app.get('/health', (req, res) => res.json({ ok: db.prepare('SELECT 1 AS ok').get().ok === 1 }));
  app.use('/api', createApi(db, { demo }));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
  return { app, db };
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  const { app, db } = createApp();
  const server = app.listen(port, () => console.log(`BuildersHub running at http://localhost:${port}`));
  // Hosts send SIGTERM before replacing a server. Finish open requests first.
  process.on('SIGTERM', () => {
    server.close(() => { db.close(); process.exit(0); });
    server.closeIdleConnections();
    setTimeout(() => process.exit(1), 8000).unref();
  });
}

module.exports = { createApp };
