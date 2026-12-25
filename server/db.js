const Database = require('better-sqlite3');
const path = require('path');

const DEFAULT_FILE = path.join(__dirname, '..', 'data.sqlite');

// Tables as of version 2, the first version that migrations start from.
const BASE_VERSION = 2;
const BASE_SCHEMA = `
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  handle TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '🙂',
  headline TEXT DEFAULT '',
  bio TEXT DEFAULT '',
  skills TEXT DEFAULT '',            -- comma separated
  location TEXT DEFAULT '',
  github_url TEXT DEFAULT '',
  availability TEXT NOT NULL DEFAULT 'both'
    CHECK (availability IN ('hackathons','projects','both','unavailable')),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE follows (
  follower_id INTEGER NOT NULL REFERENCES users(id),
  followee_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (follower_id, followee_id)
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  tagline TEXT DEFAULT '',
  description TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','recruiting','paused','completed')),
  origin TEXT NOT NULL DEFAULT 'hackathon' CHECK (origin IN ('hackathon','side_project','coursework','startup')),
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','draft')),
  tags TEXT DEFAULT '',
  github_url TEXT DEFAULT '',
  devpost_url TEXT DEFAULT '',
  discord_url TEXT DEFAULT '',
  hackathon_name TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE project_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  role TEXT DEFAULT 'Member',
  UNIQUE (project_id, user_id)
);

CREATE TABLE project_follows (
  user_id INTEGER NOT NULL REFERENCES users(id),
  project_id INTEGER NOT NULL REFERENCES projects(id),
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, project_id)
);

CREATE TABLE open_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  filled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role_id INTEGER NOT NULL REFERENCES open_roles(id),
  applicant_id INTEGER NOT NULL REFERENCES users(id),
  pitch TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (role_id, applicant_id)
);

CREATE TABLE invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  inviter_id INTEGER NOT NULL REFERENCES users(id),
  invitee_id INTEGER NOT NULL REFERENCES users(id),
  role_title TEXT DEFAULT 'Member',
  message TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (project_id, invitee_id)
);

CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_id INTEGER NOT NULL REFERENCES users(id),
  project_id INTEGER REFERENCES projects(id),   -- set when it's a project update
  kind TEXT NOT NULL DEFAULT 'post' CHECK (kind IN ('post','teammates','update','launch')),
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','draft')),
  body TEXT NOT NULL,
  link_url TEXT DEFAULT '',
  link_label TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id),
  author_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id INTEGER NOT NULL REFERENCES users(id),
  recipient_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  actor_id INTEGER REFERENCES users(id),
  type TEXT NOT NULL,   -- follow | application | application_decision | message | project_update | invitation | invitation_decision | comment
  text TEXT NOT NULL,
  href TEXT DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
`;

// Each entry takes the database from `version - 1` to `version`. Add new ones at
// the end and never edit one that has shipped: databases that already ran it
// won't run it again.
const MIGRATIONS = [
  {
    // Real accounts, blocking and reporting. Seeded demo users keep a null password.
    version: 3,
    sql: `
      ALTER TABLE users ADD COLUMN email TEXT;
      ALTER TABLE users ADD COLUMN password_hash TEXT;
      ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0;
      CREATE UNIQUE INDEX users_email ON users (email);
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        expires_at TEXT NOT NULL
      );
      CREATE TABLE blocks (
        blocker_id INTEGER NOT NULL REFERENCES users(id),
        blocked_id INTEGER NOT NULL REFERENCES users(id),
        PRIMARY KEY (blocker_id, blocked_id)
      );
      CREATE TABLE reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reporter_id INTEGER NOT NULL REFERENCES users(id),
        target_type TEXT NOT NULL CHECK (target_type IN ('post','comment','message','user','project')),
        target_id INTEGER NOT NULL,
        author_id INTEGER NOT NULL REFERENCES users(id),
        snapshot TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','dismissed','actioned')),
        created_at TEXT DEFAULT (datetime('now'))
      );
    `,
  },
];

function migrate(db, migrations = MIGRATIONS) {
  let version = db.pragma('user_version', { simple: true });

  const run = (sql, to) => {
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${to}`);
    })();
    version = to;
  };

  const hasTables = db.prepare(`SELECT COUNT(*) c FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).get().c > 0;
  if (!hasTables) run(BASE_SCHEMA, BASE_VERSION);

  const latest = migrations.length ? migrations[migrations.length - 1].version : BASE_VERSION;
  if (version < BASE_VERSION || version > latest) {
    throw new Error(`This database is version ${version}, but this code supports ${BASE_VERSION} to ${latest}. Nothing was changed.`);
  }

  for (const m of migrations) {
    if (m.version > version) run(m.sql, m.version);
  }
}

function createDb(file) {
  const db = new Database(file || process.env.DATABASE_FILE || DEFAULT_FILE);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

module.exports = { createDb, migrate, BASE_VERSION };
