const express = require('express');
const path = require('path');
const fs = require('fs');
const { createDb } = require('./db');
const { seed } = require('./seed');
const { createApi } = require('./api');

function createApp(dbFile) {
  const db = createDb(dbFile);
  const empty = db.prepare('SELECT COUNT(*) c FROM users').get().c === 0;
  if (empty || process.env.RESEED === '1') seed(db);

  const app = express();
  app.use('/api', createApi(db));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
  return { app, db };
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  const { app } = createApp();
  app.listen(port, () => console.log(`BuildersHub running at http://localhost:${port}`));
}

module.exports = { createApp };
