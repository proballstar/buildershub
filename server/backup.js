// Copies the live database safely while the server is running.
//   npm run backup -- /backups/buildershub.sqlite
const fs = require('fs');
const { createDb } = require('./db');

const target = process.argv[2];
if (!target || fs.existsSync(target)) {
  console.error(target ? `${target} already exists` : 'Usage: npm run backup -- <new file>');
  process.exit(1);
}
createDb().backup(target).then(() => console.log(`Saved ${target}`), (err) => { console.error(err.message); process.exit(1); });
