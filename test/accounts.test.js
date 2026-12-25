const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('node:child_process');
const { createApp } = require('../server/index');

const FILE = path.join(__dirname, 'test-accounts.sqlite');
const clean = () => { for (const end of ['', '-wal', '-shm']) fs.rmSync(FILE + end, { force: true }); };
let server, base, db;

async function call(method, url, { cookie = '', body } = {}) {
  const res = await fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json(), setCookie: res.headers.get('set-cookie') || '' };
}
async function signUp(handle, extra = {}) {
  const r = await call('POST', '/api/auth/signup', {
    body: { name: handle, handle, email: `${handle}@example.test`, password: 'correct horse', ...extra },
  });
  return { ...r, cookie: r.setCookie.split(';')[0], id: r.data.user && r.data.user.id };
}

before(async () => {
  clean();
  const created = createApp(FILE, { demo: false });
  db = created.db;
  await new Promise((resolve) => { server = created.app.listen(0, resolve); });
  base = `http://localhost:${server.address().port}`;
});
after(() => { server.close(); db.close(); clean(); });

test('outside demo mode nothing is seeded and demo login does not exist', async () => {
  assert.deepEqual((await call('GET', '/api/users')).data, []);
  assert.equal((await call('POST', '/api/auth/demo', { body: { user_id: 1 } })).status, 401);
  assert.deepEqual((await call('GET', '/api/auth/me')).data, { user: null, demo: false });
});

test('sign up, log out, log in', async () => {
  const a = await signUp('ana');
  assert.equal(a.status, 201);
  assert.match(a.setCookie, /HttpOnly/i);
  assert.match(a.setCookie, /SameSite=Lax/i);
  assert.equal((await call('GET', '/api/auth/me', { cookie: a.cookie })).data.user.handle, 'ana');

  await call('POST', '/api/auth/logout', { cookie: a.cookie });
  assert.equal((await call('GET', '/api/auth/me', { cookie: a.cookie })).data.user, null, 'the old cookie stops working');

  const login = (password) => call('POST', '/api/auth/login', { body: { email: ' ANA@example.test ', password } });
  assert.equal((await login('wrong password')).status, 401);
  assert.equal((await login('correct horse')).status, 200);
});

test('sign up refuses bad or taken details', async () => {
  assert.equal((await signUp('ana', { email: 'new@example.test' })).status, 409);
  assert.equal((await signUp('ana2', { email: 'Ana@Example.test' })).status, 409);
  assert.equal((await signUp('x')).status, 400);
  assert.equal((await signUp('bea', { email: 'nope' })).status, 400);
  assert.equal((await signUp('bea', { password: 'short' })).status, 400);
  assert.equal((await signUp('bea', { password: 12345678 })).status, 400);
});

test('emails, hashes and session tokens never leak', async () => {
  const s = await signUp('leaky');
  for (const url of ['/api/users', `/api/users/${s.id}`]) {
    const text = JSON.stringify((await call('GET', url, { cookie: s.cookie })).data);
    assert.ok(!/example\.test|password|is_admin/.test(text), url);
  }
  const token = s.cookie.split('=')[1];
  assert.equal(db.prepare('SELECT COUNT(*) c FROM sessions WHERE token_hash = ?').get(token).c, 0, 'only a hash is stored');
});

test('the old x-user-id header does nothing, and visitors can only read public pages', async () => {
  const res = await fetch(base + '/api/messages', { headers: { 'x-user-id': '1' } });
  assert.equal(res.status, 401);
  for (const url of ['/api/feed', '/api/projects', '/api/users', '/api/hackathons'])
    assert.equal((await call('GET', url)).status, 200, url);
  for (const [method, url] of [['POST', '/api/posts'], ['GET', '/api/notifications'], ['GET', '/api/blocks'], ['DELETE', '/api/projects/1'], ['GET', '/api/admin/reports']])
    assert.equal((await call(method, url)).status, 401, url);
});

test('expired sessions are refused', async () => {
  const s = await signUp('expired');
  db.prepare('UPDATE sessions SET expires_at = ? WHERE user_id = ?').run('2020-01-01T00:00:00.000Z', s.id);
  assert.equal((await call('GET', '/api/messages', { cookie: s.cookie })).status, 401);
});

test('password guessing is slowed down, also in parallel', async () => {
  await signUp('target');
  const tries = await Promise.all(Array.from({ length: 14 }, () =>
    call('POST', '/api/auth/login', { body: { email: 'target@example.test', password: 'guess' } })));
  assert.equal(tries.filter((t) => t.status === 401).length, 10);
  assert.equal(tries.filter((t) => t.status === 429).length, 4);
});

test('blocking hides both people from each other and stops contact', async () => {
  const [a, b, c] = [await signUp('blocker'), await signUp('blocked'), await signUp('bystander')];
  const post = (await call('POST', '/api/posts', { cookie: b.cookie, body: { body: 'from blocked' } })).data;
  await call('POST', `/api/posts/${post.id}/comments`, { cookie: c.cookie, body: { body: 'hi' } });
  const own = (await call('POST', '/api/posts', { cookie: c.cookie, body: { body: 'neutral' } })).data;
  await call('POST', `/api/posts/${own.id}/comments`, { cookie: b.cookie, body: { body: 'comment from blocked' } });
  await call('POST', `/api/messages/${a.id}`, { cookie: b.cookie, body: { body: 'hey' } });
  const project = (await call('POST', '/api/projects', { cookie: a.cookie, body: { name: 'Mine' } })).data;
  const role = (await call('POST', `/api/projects/${project.id}/roles`, { cookie: a.cookie, body: { title: 'Dev' } })).data;

  assert.equal((await call('POST', `/api/users/${b.id}/block`, { cookie: a.cookie })).status, 200);

  for (const [me, them] of [[a, b], [b, a]]) {
    assert.equal((await call('GET', `/api/users/${them.id}`, { cookie: me.cookie })).status, 404);
    assert.equal((await call('POST', `/api/messages/${them.id}`, { cookie: me.cookie, body: { body: 'x' } })).status, 404);
    assert.equal((await call('POST', `/api/users/${them.id}/follow`, { cookie: me.cookie })).status, 404);
    assert.ok(!(await call('GET', '/api/users', { cookie: me.cookie })).data.some((u) => u.id === them.id));
  }
  const feed = (await call('GET', '/api/feed', { cookie: a.cookie })).data;
  assert.ok(!JSON.stringify(feed).includes('from blocked'), 'posts and comments are hidden');
  assert.deepEqual((await call('GET', '/api/messages', { cookie: a.cookie })).data, []);
  assert.equal((await call('GET', '/api/badges', { cookie: a.cookie })).data.messages, 0);
  assert.equal((await call('POST', `/api/roles/${role.id}/apply`, { cookie: b.cookie, body: {} })).status, 404);
  assert.equal((await call('POST', `/api/projects/${project.id}/invite`, { cookie: a.cookie, body: { user_id: b.id } })).status, 404);
  assert.ok(JSON.stringify((await call('GET', '/api/feed', { cookie: c.cookie })).data).includes('from blocked'), 'others still see it');

  assert.deepEqual((await call('GET', '/api/blocks', { cookie: a.cookie })).data.map((u) => u.id), [b.id]);
  await call('DELETE', `/api/users/${b.id}/block`, { cookie: a.cookie });
  assert.equal((await call('GET', `/api/users/${b.id}`, { cookie: a.cookie })).status, 200);
});

test('reports reach an admin, who can remove content or suspend the author', async () => {
  const [bad, reporter, outsider] = [await signUp('spammer'), await signUp('reporter'), await signUp('outsider')];
  const admin = await signUp('boss');
  const post = (await call('POST', '/api/posts', { cookie: bad.cookie, body: { body: 'buy my coins' } })).data;
  const dm = (await call('POST', `/api/messages/${reporter.id}`, { cookie: bad.cookie, body: { body: 'rude words' } })).data;
  const report = (who, target_type, target_id, reason = 'Spam') =>
    call('POST', '/api/reports', { cookie: who.cookie, body: { target_type, target_id, reason } });

  assert.equal((await report(reporter, 'post', post.id)).status, 201);
  assert.equal((await report(reporter, 'post', post.id)).status, 201, 'reporting twice is harmless');
  assert.equal((await report(reporter, 'message', dm.id)).status, 201);
  assert.equal((await report(outsider, 'message', dm.id)).status, 404, 'private messages of others stay private');
  assert.equal((await report(reporter, 'post', post.id, ' ')).status, 400);
  assert.equal((await report(bad, 'post', post.id)).status, 400);
  assert.equal((await report(reporter, 'sessions', 1)).status, 404);
  assert.equal((await report(reporter, 'constructor', 1)).status, 404);

  assert.equal((await call('GET', '/api/admin/reports', { cookie: admin.cookie })).status, 403);
  const out = execFileSync(process.execPath, ['server/admin.js', 'grant', 'boss'], { cwd: path.join(__dirname, '..'), env: { ...process.env, DATABASE_FILE: FILE } });
  assert.match(String(out), /now an admin/);
  const queue = (await call('GET', '/api/admin/reports', { cookie: admin.cookie })).data;
  assert.deepEqual(queue.map((r) => [r.target_type, r.snapshot, r.author.handle]), [['post', 'buy my coins', 'spammer'], ['message', 'rude words', 'spammer']]);

  const act = (id, action) => call('POST', `/api/admin/reports/${id}`, { cookie: admin.cookie, body: { action } });
  assert.equal((await act(queue[1].id, 'remove')).status, 400);
  assert.equal((await act(queue[0].id, 'remove')).status, 200);
  assert.ok(!JSON.stringify((await call('GET', '/api/feed')).data).includes('buy my coins'));
  assert.equal((await act(queue[1].id, 'suspend')).status, 200);
  assert.deepEqual((await call('GET', '/api/admin/reports', { cookie: admin.cookie })).data, []);

  assert.equal((await call('GET', '/api/messages', { cookie: bad.cookie })).status, 401, 'their session ends');
  assert.equal((await call('POST', '/api/auth/login', { body: { email: 'spammer@example.test', password: 'correct horse' } })).status, 403);
  assert.equal((await call('GET', `/api/users/${bad.id}`)).status, 404);
});
