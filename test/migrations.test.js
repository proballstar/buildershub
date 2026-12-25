const { test } = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');
const { migrate, BASE_VERSION } = require('../server/db');

const next = BASE_VERSION + 1;
const version = (db) => db.pragma('user_version', { simple: true });

test('a new version keeps existing data', () => {
  const db = new Database(':memory:');
  migrate(db, []);
  db.prepare("INSERT INTO users (handle, name) VALUES ('ada', 'Ada')").run();
  const steps = [{ version: next, sql: "ALTER TABLE users ADD COLUMN pronouns TEXT DEFAULT ''" }];
  migrate(db, steps);
  migrate(db, steps); // running again changes nothing
  assert.equal(version(db), next);
  assert.deepEqual(db.prepare('SELECT name, pronouns FROM users').all(), [{ name: 'Ada', pronouns: '' }]);
});

test('a failed step is undone completely', () => {
  const db = new Database(':memory:');
  migrate(db, []);
  const sql = 'ALTER TABLE users ADD COLUMN extra TEXT; SELECT * FROM no_such_table;';
  assert.throws(() => migrate(db, [{ version: next, sql }]));
  assert.equal(version(db), BASE_VERSION);
  assert.ok(!db.pragma('table_info(users)').some((c) => c.name === 'extra'));
});

test('refuses a database it does not understand instead of wiping it', () => {
  for (const v of [1, 99]) {
    const db = new Database(':memory:');
    db.exec("CREATE TABLE users (name TEXT); INSERT INTO users VALUES ('Ada')");
    db.pragma(`user_version = ${v}`);
    assert.throws(() => migrate(db, []), /Nothing was changed/);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM users').get().c, 1);
  }
});
