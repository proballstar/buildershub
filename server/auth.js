// Accounts and sessions: scrypt password hashes and an HttpOnly session cookie.
// Only a hash of the session token is stored, so a leaked database can't be
// used to log in.
const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'bh_session';
const SESSION_DAYS = 30;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

async function checkPassword(password, stored) {
  // Unknown emails do the same work, so timing doesn't reveal who has an account.
  const [salt, key] = (stored || `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':').map((h) => Buffer.from(h, 'hex'));
  const matches = crypto.timingSafeEqual(await scrypt(password, salt, 64), key);
  return matches && Boolean(stored);
}

// Counts attempts per key in memory. Enough for one server; it resets on restart.
function rateLimit(max, windowMs) {
  const attempts = new Map();
  return {
    blocked(key) {
      const entry = attempts.get(key);
      return Boolean(entry && entry.until > Date.now() && entry.count >= max);
    },
    add(key) {
      const now = Date.now();
      if (attempts.size > 10000) for (const [k, e] of attempts) if (e.until <= now) attempts.delete(k);
      const entry = attempts.get(key);
      if (entry && entry.until > now) entry.count++;
      else attempts.set(key, { count: 1, until: now + windowMs });
    },
    clear(key) { attempts.delete(key); },
  };
}

function createAuth(db, { demo = false } = {}) {
  const secure = process.env.NODE_ENV === 'production';
  const failedLogins = rateLimit(10, 15 * 60 * 1000);
  // Generous, because a whole hackathon can share one network address.
  const signups = rateLimit(200, 60 * 60 * 1000);

  function readToken(req) {
    const match = /(?:^|;\s*)bh_session=([a-f0-9]{64})(?:;|$)/.exec(req.get('cookie') || '');
    return match && match[1];
  }

  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(sha256(token), userId, expires.toISOString());
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure, expires, path: '/' });
  }

  // Sets req.userId when the request carries a valid session.
  function loadUser(req, res, next) {
    const token = readToken(req);
    const row = token && db.prepare(
      `SELECT u.id, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.suspended = 0`
    ).get(sha256(token), new Date().toISOString());
    req.userId = row ? row.id : 0;
    req.isAdmin = Boolean(row && row.is_admin);
    next();
  }

  const accountOf = (id) => id
    ? db.prepare('SELECT id, handle, name, email, is_admin FROM users WHERE id = ?').get(id)
    : null;

  function routes(api) {
    api.get('/auth/me', (req, res) => res.json({ user: accountOf(req.userId), demo }));

    api.post('/auth/signup', async (req, res) => {
      const { name, handle, email, password } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanHandle = String(handle || '').trim().toLowerCase();
      if (!name || !name.trim()) return res.status(400).json({ error: 'Please enter your name' });
      if (!/^[a-z0-9_]{3,20}$/.test(cleanHandle)) return res.status(400).json({ error: 'Usernames are 3 to 20 letters, numbers or underscores' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return res.status(400).json({ error: 'Please enter a valid email address' });
      if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > MAX_PASSWORD)
        return res.status(400).json({ error: `Use ${MIN_PASSWORD} to ${MAX_PASSWORD} characters for your password.` });
      if (signups.blocked(req.ip)) return res.status(429).json({ error: 'Too many new accounts from this network. Please try again later.' });
      signups.add(req.ip);

      const hash = await hashPassword(password);
      const taken = db.prepare('SELECT email FROM users WHERE email = ? OR handle = ?').get(cleanEmail, cleanHandle);
      if (taken) {
        return res.status(409).json({ error: taken.email === cleanEmail ? 'That email already has an account. Try logging in.' : 'That username is taken. Try a different one.' });
      }
      const { lastInsertRowid } = db.prepare('INSERT INTO users (handle, name, email, password_hash) VALUES (?,?,?,?)')
        .run(cleanHandle, name.trim(), cleanEmail, hash);
      startSession(res, lastInsertRowid);
      res.status(201).json({ user: accountOf(lastInsertRowid), demo });
    });

    api.post('/auth/login', async (req, res) => {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '').slice(0, MAX_PASSWORD + 1);
      if (failedLogins.blocked(email)) return res.status(429).json({ error: 'Too many tries. Please wait 15 minutes.' });
      failedLogins.add(email); // before the slow check, so parallel guesses all count
      const user = db.prepare('SELECT id, password_hash, suspended FROM users WHERE email = ?').get(email);
      if (!(await checkPassword(password, user && user.password_hash))) {
        return res.status(401).json({ error: 'That email and password do not match. Check both and try again.' });
      }
      if (user.suspended) return res.status(403).json({ error: 'This account is suspended' });
      failedLogins.clear(email);
      startSession(res, user.id);
      res.json({ user: accountOf(user.id), demo });
    });

    api.post('/auth/logout', (req, res) => {
      const token = readToken(req);
      if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
      res.clearCookie(COOKIE, { path: '/' });
      res.json({ ok: true });
    });

    // Demo mode only: step into a seeded account. Real accounts have a password
    // and can never be opened this way.
    if (demo) {
      api.post('/auth/demo', (req, res) => {
        const user = db.prepare('SELECT id FROM users WHERE id = ? AND password_hash IS NULL AND suspended = 0').get(Number(req.body?.user_id));
        if (!user) return res.status(404).json({ error: 'Demo account not found' });
        startSession(res, user.id);
        res.json({ user: accountOf(user.id), demo });
      });
      api.get('/auth/demo', (req, res) => {
        res.json(db.prepare('SELECT id, name FROM users WHERE password_hash IS NULL AND suspended = 0 ORDER BY id').all());
      });
    }
  }

  return { loadUser, routes };
}

module.exports = { createAuth, hashPassword };
