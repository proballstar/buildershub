const Database = require('better-sqlite3');
const path = require('path');

// Bump when the schema changes; older demo databases are rebuilt from scratch.
const SCHEMA_VERSION = 2;

function createDb(file) {
  const db = new Database(file || path.join(__dirname, '..', 'data.sqlite'));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  if (db.pragma('user_version', { simple: true }) !== SCHEMA_VERSION) {
    db.pragma('foreign_keys = OFF');
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).all();
    for (const t of tables) db.exec(`DROP TABLE IF EXISTS "${t.name}"`);
    db.pragma(`user_version = ${SCHEMA_VERSION}`);
    db.pragma('foreign_keys = ON');
  }

  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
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

  CREATE TABLE IF NOT EXISTS follows (
    follower_id INTEGER NOT NULL REFERENCES users(id),
    followee_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (follower_id, followee_id)
  );

  CREATE TABLE IF NOT EXISTS projects (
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

  CREATE TABLE IF NOT EXISTS project_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    role TEXT DEFAULT 'Member',
    UNIQUE (project_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS project_follows (
    user_id INTEGER NOT NULL REFERENCES users(id),
    project_id INTEGER NOT NULL REFERENCES projects(id),
    created_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, project_id)
  );

  CREATE TABLE IF NOT EXISTS open_roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    filled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role_id INTEGER NOT NULL REFERENCES open_roles(id),
    applicant_id INTEGER NOT NULL REFERENCES users(id),
    pitch TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE (role_id, applicant_id)
  );

  CREATE TABLE IF NOT EXISTS invitations (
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

  CREATE TABLE IF NOT EXISTS posts (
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

  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL REFERENCES posts(id),
    author_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL REFERENCES users(id),
    recipient_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    actor_id INTEGER REFERENCES users(id),
    type TEXT NOT NULL,   -- follow | application | application_decision | message | project_update | invitation | invitation_decision | comment
    text TEXT NOT NULL,
    href TEXT DEFAULT '',
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );
  `);

  return db;
}

module.exports = { createDb };
