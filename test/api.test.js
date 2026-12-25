const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const { createApp } = require('../server/index');

const TEST_DB = path.join(__dirname, 'test.sqlite');
let server, base;

// Logs in to a seeded demo account once and reuses its cookie. Pass `cookie` for
// a real account, or `user: null` for a visitor.
const cookies = new Map();
async function cookieFor(user) {
  if (!cookies.has(user)) {
    const r = await fetch(base + '/api/auth/demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: user }) });
    cookies.set(user, sessionCookie(r));
  }
  return cookies.get(user);
}
const sessionCookie = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

async function req(method, url, { user = 1, cookie, body } = {}) {
  return fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', cookie: cookie ?? (user ? await cookieFor(user) : '') },
    body: body ? JSON.stringify(body) : undefined,
  });
}

before(async () => {
  for (const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) fs.rmSync(f, { force: true });
  const { app } = createApp(TEST_DB, { demo: true });
  await new Promise(resolve => { server = app.listen(0, resolve); });
  base = `http://localhost:${server.address().port}`;
});

after(() => {
  server.close();
  for (const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) fs.rmSync(f, { force: true });
});

test('seeded users, projects, and feed are available', async () => {
  const users = await (await req('GET', '/api/users')).json();
  assert.ok(users.length >= 5, 'has several demo users');
  const projects = await (await req('GET', '/api/projects')).json();
  assert.ok(projects.length >= 3, 'has several demo projects');
  const feed = await (await req('GET', '/api/feed')).json();
  assert.ok(feed.length >= 5, 'feed has posts');
  assert.ok(feed[0].author.name, 'posts include author info');
});

test('follow and unfollow a user, with notification', async () => {
  let r = await req('POST', '/api/users/6/follow', { user: 1 });
  assert.deepEqual(await r.json(), { following: true });
  const notifs = await (await req('GET', '/api/notifications', { user: 6 })).json();
  assert.ok(notifs.some(n => n.type === 'follow' && n.actor_id === 1), 'followee got a notification');
  r = await req('POST', '/api/users/6/follow', { user: 1 });
  assert.deepEqual(await r.json(), { following: false });
});

test('cannot follow yourself', async () => {
  const r = await req('POST', '/api/users/1/follow', { user: 1 });
  assert.equal(r.status, 400);
});

test('create a looking-for-teammates post with hackathon link', async () => {
  const r = await req('POST', '/api/posts', {
    user: 2,
    body: { body: 'Need a designer for CalHacks!', kind: 'teammates', link_url: 'https://calhacks.io', link_label: 'CalHacks 11' },
  });
  assert.equal(r.status, 201);
  const post = await r.json();
  assert.equal(post.kind, 'teammates');
  assert.equal(post.link_url, 'https://calhacks.io');
  const feed = await (await req('GET', '/api/feed')).json();
  assert.equal(feed[0].id, post.id, 'new post appears first in feed');
});

test('post validation: empty body rejected', async () => {
  const r = await req('POST', '/api/posts', { user: 1, body: { body: '   ' } });
  assert.equal(r.status, 400);
});

test('create project with links, add role, apply, accept', async () => {
  // 1. Owner (user 4) creates a project with external links
  let r = await req('POST', '/api/projects', {
    user: 4,
    body: {
      name: 'PixelPledge', tagline: 'Design accountability app', status: 'recruiting',
      github_url: 'https://github.com/j/pixelpledge', devpost_url: 'https://devpost.com/software/pixelpledge',
      discord_url: 'https://discord.gg/pixelpledge',
    },
  });
  assert.equal(r.status, 201);
  const project = await r.json();
  assert.equal(project.github_url, 'https://github.com/j/pixelpledge');
  assert.ok(project.members.some(m => m.user.id === 4), 'owner auto-added as member');

  // 2. Owner adds an open role
  r = await req('POST', `/api/projects/${project.id}/roles`, { user: 4, body: { title: 'iOS dev', description: 'SwiftUI' } });
  assert.equal(r.status, 201);
  const role = await r.json();

  // 3. Non-owner cannot add roles
  r = await req('POST', `/api/projects/${project.id}/roles`, { user: 5, body: { title: 'sneaky' } });
  assert.equal(r.status, 403);

  // 4. Another user applies
  r = await req('POST', `/api/roles/${role.id}/apply`, { user: 7, body: { pitch: 'I know SwiftUI well.' } });
  assert.equal(r.status, 201);
  const application = await r.json();
  assert.equal(application.status, 'pending');

  // duplicate application rejected
  r = await req('POST', `/api/roles/${role.id}/apply`, { user: 7, body: {} });
  assert.equal(r.status, 409);

  // owner cannot apply to own project
  r = await req('POST', `/api/roles/${role.id}/apply`, { user: 4, body: {} });
  assert.equal(r.status, 400);

  // owner got an application notification
  let notifs = await (await req('GET', '/api/notifications', { user: 4 })).json();
  assert.ok(notifs.some(n => n.type === 'application'), 'owner notified of application');

  // 5. Random user cannot decide; owner accepts
  r = await req('PATCH', `/api/applications/${application.id}`, { user: 5, body: { status: 'accepted' } });
  assert.equal(r.status, 403);
  r = await req('PATCH', `/api/applications/${application.id}`, { user: 4, body: { status: 'accepted' } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, 'accepted');

  // applicant became a member, role filled, applicant notified
  const detail = await (await req('GET', `/api/projects/${project.id}`, { user: 4 })).json();
  assert.ok(detail.members.some(m => m.user.id === 7), 'applicant added to team');
  assert.equal(detail.roles.find(x => x.id === role.id).filled, 1, 'role marked filled');
  notifs = await (await req('GET', '/api/notifications', { user: 7 })).json();
  assert.ok(notifs.some(n => n.type === 'application_decision'), 'applicant notified of decision');

  // 6. Member posts a project update; non-member cannot
  r = await req('POST', '/api/posts', { user: 7, body: { body: 'Shipped onboarding!', kind: 'update', project_id: project.id } });
  assert.equal(r.status, 201);
  r = await req('POST', '/api/posts', { user: 2, body: { body: 'not my project', kind: 'update', project_id: project.id } });
  assert.equal(r.status, 403);

  // 7. Owner changes status; non-owner cannot
  r = await req('PATCH', `/api/projects/${project.id}`, { user: 4, body: { status: 'paused' } });
  assert.equal((await r.json()).status, 'paused');
  r = await req('PATCH', `/api/projects/${project.id}`, { user: 5, body: { status: 'completed' } });
  assert.equal(r.status, 403);
  r = await req('PATCH', `/api/projects/${project.id}`, { user: 4, body: { status: 'bogus' } });
  assert.equal(r.status, 400);
});

test('project status filter works', async () => {
  const recruiting = await (await req('GET', '/api/projects?status=recruiting')).json();
  assert.ok(recruiting.every(p => p.status === 'recruiting'));
});

test('direct messaging: send, thread, unread counts, notification', async () => {
  let r = await req('POST', '/api/messages/3', { user: 5, body: { body: 'Priya, want to team up for HackTheNorth?' } });
  assert.equal(r.status, 201);

  // recipient sees unread badge
  const badges = await (await req('GET', '/api/badges', { user: 3 })).json();
  assert.ok(badges.messages >= 1, 'recipient has unread messages');

  // recipient got notification
  const notifs = await (await req('GET', '/api/notifications', { user: 3 })).json();
  assert.ok(notifs.some(n => n.type === 'message' && n.actor_id === 5));

  // opening the thread returns the message and marks it read
  const thread = await (await req('GET', '/api/messages/5', { user: 3 })).json();
  assert.equal(thread.messages.at(-1).body, 'Priya, want to team up for HackTheNorth?');
  const after = await (await req('GET', '/api/badges', { user: 3 })).json();
  assert.equal(after.messages, badges.messages - 1, 'opening thread marks messages read');

  // threads list includes the conversation
  const threads = await (await req('GET', '/api/messages', { user: 5 })).json();
  assert.ok(threads.some(t => t.user.id === 3));

  // cannot message yourself, cannot send empty
  assert.equal((await req('POST', '/api/messages/5', { user: 5, body: { body: 'hi me' } })).status, 400);
  assert.equal((await req('POST', '/api/messages/3', { user: 5, body: { body: '' } })).status, 400);
});

test('notifications can be marked read', async () => {
  await req('POST', '/api/notifications/read', { user: 3 });
  const badges = await (await req('GET', '/api/badges', { user: 3 })).json();
  assert.equal(badges.notifications, 0);
});

test('user profile aggregates posts, projects, follow stats', async () => {
  const u = await (await req('GET', '/api/users/1', { user: 2 })).json();
  assert.ok(u.followers >= 1);
  assert.ok(u.posts.length >= 1);
  assert.ok(u.projects.length >= 1);
  assert.equal(typeof u.is_following, 'boolean');
});

test('edit own profile with availability; cannot edit others; URL validated', async () => {
  let r = await req('PATCH', '/api/users/1', { user: 1, body: { headline: 'Updated headline', availability: 'projects' } });
  assert.equal(r.status, 200);
  const u = await r.json();
  assert.equal(u.headline, 'Updated headline');
  assert.equal(u.availability, 'projects');

  assert.equal((await req('PATCH', '/api/users/2', { user: 1, body: { name: 'Hacked' } })).status, 403);
  assert.equal((await req('PATCH', '/api/users/1', { user: 1, body: { name: '' } })).status, 400);
  assert.equal((await req('PATCH', '/api/users/1', { user: 1, body: { availability: 'sometimes' } })).status, 400);
  assert.equal((await req('PATCH', '/api/users/1', { user: 1, body: { github_url: 'not-a-url' } })).status, 400);
});

test('availability filter on people discovery', async () => {
  const rows = await (await req('GET', '/api/users?availability=hackathons')).json();
  assert.ok(rows.length >= 1);
  assert.ok(rows.every(u => u.availability === 'hackathons'));
});

test('edit and delete own posts only', async () => {
  const post = await (await req('POST', '/api/posts', { user: 2, body: { body: 'editable post' } })).json();
  let r = await req('PATCH', `/api/posts/${post.id}`, { user: 2, body: { body: 'edited body' } });
  assert.equal((await r.json()).body, 'edited body');
  assert.equal((await req('PATCH', `/api/posts/${post.id}`, { user: 3, body: { body: 'hijack' } })).status, 403);
  assert.equal((await req('DELETE', `/api/posts/${post.id}`, { user: 3 })).status, 403);
  assert.equal((await req('DELETE', `/api/posts/${post.id}`, { user: 2 })).status, 200);
  assert.equal((await req('PATCH', `/api/posts/${post.id}`, { user: 2, body: { body: 'x' } })).status, 404);
});

test('post link URL is validated', async () => {
  const r = await req('POST', '/api/posts', { user: 1, body: { body: 'bad link', link_url: 'javascript:alert(1)' } });
  assert.equal(r.status, 400);
});

test('draft posts are private until published', async () => {
  const draft = await (await req('POST', '/api/posts', { user: 2, body: { body: 'secret draft', visibility: 'draft' } })).json();
  const feedOther = await (await req('GET', '/api/feed', { user: 3 })).json();
  assert.ok(!feedOther.some(p => p.id === draft.id), 'draft hidden from others');
  const feedMine = await (await req('GET', '/api/feed', { user: 2 })).json();
  assert.ok(feedMine.some(p => p.id === draft.id), 'draft visible to author');
  const profileOther = await (await req('GET', '/api/users/2', { user: 3 })).json();
  assert.ok(!profileOther.posts.some(p => p.id === draft.id), 'draft hidden on profile for others');

  await req('PATCH', `/api/posts/${draft.id}`, { user: 2, body: { visibility: 'public' } });
  const feedAfter = await (await req('GET', '/api/feed', { user: 3 })).json();
  assert.ok(feedAfter.some(p => p.id === draft.id), 'published draft now visible');
  await req('DELETE', `/api/posts/${draft.id}`, { user: 2 });
});

test('comments: create, edit own, delete rules', async () => {
  const post = await (await req('POST', '/api/posts', { user: 1, body: { body: 'comment on me' } })).json();
  let r = await req('POST', `/api/posts/${post.id}/comments`, { user: 2, body: { body: 'nice!' } });
  assert.equal(r.status, 201);
  const c = await r.json();

  // post author got a notification
  const notifs = await (await req('GET', '/api/notifications', { user: 1 })).json();
  assert.ok(notifs.some(n => n.type === 'comment' && n.actor_id === 2));

  assert.equal((await req('POST', `/api/posts/${post.id}/comments`, { user: 2, body: { body: ' ' } })).status, 400);
  assert.equal((await req('PATCH', `/api/comments/${c.id}`, { user: 3, body: { body: 'hijack' } })).status, 403);
  r = await req('PATCH', `/api/comments/${c.id}`, { user: 2, body: { body: 'very nice!' } });
  assert.equal((await r.json()).body, 'very nice!');

  // random user cannot delete; post author can
  assert.equal((await req('DELETE', `/api/comments/${c.id}`, { user: 4 })).status, 403);
  assert.equal((await req('DELETE', `/api/comments/${c.id}`, { user: 1 })).status, 200);
  await req('DELETE', `/api/posts/${post.id}`, { user: 1 });
});

test('draft project hidden from others; origin filter; edit/delete project', async () => {
  // seed contains GraphGarden (id 5) as lena's (user 6) draft
  const listOther = await (await req('GET', '/api/projects', { user: 1 })).json();
  assert.ok(!listOther.some(p => p.name === 'GraphGarden'), 'draft project hidden from others');
  const listOwner = await (await req('GET', '/api/projects', { user: 6 })).json();
  assert.ok(listOwner.some(p => p.name === 'GraphGarden'), 'draft visible to owner');
  assert.equal((await req('GET', '/api/projects/5', { user: 1 })).status, 404, 'draft detail 404s for others');

  const side = await (await req('GET', '/api/projects?origin=side_project', { user: 6 })).json();
  assert.ok(side.every(p => p.origin === 'side_project'));

  // owner edits fields; invalid origin/url rejected; non-owner cannot delete
  let r = await req('PATCH', '/api/projects/5', { user: 6, body: { tagline: 'new tagline', origin: 'coursework' } });
  const edited = await r.json();
  assert.equal(edited.tagline, 'new tagline');
  assert.equal(edited.origin, 'coursework');
  assert.equal((await req('PATCH', '/api/projects/5', { user: 6, body: { origin: 'dream' } })).status, 400);
  assert.equal((await req('PATCH', '/api/projects/5', { user: 6, body: { github_url: 'ftp://nope' } })).status, 400);
  assert.equal((await req('DELETE', '/api/projects/5', { user: 1 })).status, 403);
  assert.equal((await req('DELETE', '/api/projects/5', { user: 6 })).status, 200);
  assert.equal((await req('GET', '/api/projects/5', { user: 6 })).status, 404);
});

test('role edit/delete by owner only', async () => {
  const proj = await (await req('POST', '/api/projects', { user: 6, body: { name: 'RoleTest' } })).json();
  const role = await (await req('POST', `/api/projects/${proj.id}/roles`, { user: 6, body: { title: 'Temp role' } })).json();
  assert.equal((await req('PATCH', `/api/roles/${role.id}`, { user: 1, body: { title: 'hijacked' } })).status, 403);
  const r = await req('PATCH', `/api/roles/${role.id}`, { user: 6, body: { title: 'Renamed role' } });
  assert.equal((await r.json()).title, 'Renamed role');
  assert.equal((await req('DELETE', `/api/roles/${role.id}`, { user: 1 })).status, 403);
  assert.equal((await req('DELETE', `/api/roles/${role.id}`, { user: 6 })).status, 200);
  await req('DELETE', `/api/projects/${proj.id}`, { user: 6 });
});

test('application withdrawal by applicant while pending', async () => {
  const proj = await (await req('POST', '/api/projects', { user: 6, body: { name: 'WithdrawTest', status: 'recruiting' } })).json();
  const role = await (await req('POST', `/api/projects/${proj.id}/roles`, { user: 6, body: { title: 'Helper' } })).json();
  const app = await (await req('POST', `/api/roles/${role.id}/apply`, { user: 2, body: { pitch: 'me!' } })).json();

  assert.equal((await req('DELETE', `/api/applications/${app.id}`, { user: 3 })).status, 403, 'only applicant can withdraw');
  assert.equal((await req('DELETE', `/api/applications/${app.id}`, { user: 2 })).status, 200);

  // withdrawn -> can re-apply; accepted -> cannot withdraw
  const app2 = await (await req('POST', `/api/roles/${role.id}/apply`, { user: 2, body: {} })).json();
  await req('PATCH', `/api/applications/${app2.id}`, { user: 6, body: { status: 'accepted' } });
  assert.equal((await req('DELETE', `/api/applications/${app2.id}`, { user: 2 })).status, 400);
  await req('DELETE', `/api/projects/${proj.id}`, { user: 6 });
});

test('invitations: invite, duplicate guard, accept adds member, decline', async () => {
  const proj = await (await req('POST', '/api/projects', { user: 6, body: { name: 'InviteTest' } })).json();
  let r = await req('POST', `/api/projects/${proj.id}/invite`, { user: 6, body: { user_id: 4, role_title: 'Designer' } });
  assert.equal(r.status, 201);
  const inv = await r.json();

  // permissions & duplicates
  assert.equal((await req('POST', `/api/projects/${proj.id}/invite`, { user: 1, body: { user_id: 5 } })).status, 403, 'non-owner cannot invite');
  assert.equal((await req('POST', `/api/projects/${proj.id}/invite`, { user: 6, body: { user_id: 4 } })).status, 409, 'duplicate pending invite blocked');
  assert.equal((await req('POST', `/api/projects/${proj.id}/invite`, { user: 6, body: { user_id: 6 } })).status, 400, 'cannot invite self');

  // invitee sees it; wrong user cannot decide
  const myInvites = await (await req('GET', '/api/invitations', { user: 4 })).json();
  assert.ok(myInvites.some(i => i.id === inv.id));
  assert.equal((await req('PATCH', `/api/invitations/${inv.id}`, { user: 5, body: { status: 'accepted' } })).status, 403);

  // accept -> member + inviter notified
  r = await req('PATCH', `/api/invitations/${inv.id}`, { user: 4, body: { status: 'accepted' } });
  assert.equal((await r.json()).status, 'accepted');
  const detail = await (await req('GET', `/api/projects/${proj.id}`, { user: 6 })).json();
  assert.ok(detail.members.some(m => m.user.id === 4), 'invitee joined the team');
  const notifs = await (await req('GET', '/api/notifications', { user: 6 })).json();
  assert.ok(notifs.some(n => n.type === 'invitation_decision'));

  // already-member guard + decided-invite guard
  assert.equal((await req('POST', `/api/projects/${proj.id}/invite`, { user: 6, body: { user_id: 4 } })).status, 400);
  assert.equal((await req('PATCH', `/api/invitations/${inv.id}`, { user: 4, body: { status: 'declined' } })).status, 400);

  // decline path
  const inv2 = await (await req('POST', `/api/projects/${proj.id}/invite`, { user: 6, body: { user_id: 5 } })).json();
  r = await req('PATCH', `/api/invitations/${inv2.id}`, { user: 5, body: { status: 'declined' } });
  assert.equal((await r.json()).status, 'declined');
  await req('DELETE', `/api/projects/${proj.id}`, { user: 6 });
});

test('project following is separate from user following and fans out updates', async () => {
  const proj = await (await req('POST', '/api/projects', { user: 6, body: { name: 'FollowTest' } })).json();
  let r = await req('POST', `/api/projects/${proj.id}/follow`, { user: 7 });
  assert.deepEqual(await r.json(), { following: true });
  const detail = await (await req('GET', `/api/projects/${proj.id}`, { user: 7 })).json();
  assert.equal(detail.follower_count, 1);
  assert.equal(detail.is_following, true);

  // update fans out a notification to project followers
  await req('POST', '/api/posts', { user: 6, body: { body: 'update for followers', kind: 'update', project_id: proj.id } });
  const notifs = await (await req('GET', '/api/notifications', { user: 7 })).json();
  assert.ok(notifs.some(n => n.type === 'project_update'));

  // unfollow toggles off
  r = await req('POST', `/api/projects/${proj.id}/follow`, { user: 7 });
  assert.deepEqual(await r.json(), { following: false });
  await req('DELETE', `/api/projects/${proj.id}`, { user: 6 });
});

test('project URL validation on create', async () => {
  const r = await req('POST', '/api/projects', { user: 1, body: { name: 'BadUrls', github_url: 'github.com/foo' } });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /GitHub link/);
});

test('seeded lifecycle scenarios all present', async () => {
  const projects = await (await req('GET', '/api/projects', { user: 6 })).json();
  for (const s of ['recruiting', 'active', 'paused', 'completed']) {
    assert.ok(projects.some(p => p.status === s), `has a ${s} project`);
  }
  const mm = await (await req('GET', '/api/projects/1', { user: 1 })).json();
  assert.ok(mm.roles.some(r => r.applications.some(a => a.status === 'pending')), 'pending applications seeded');
  const cs = await (await req('GET', '/api/projects/2', { user: 3 })).json();
  assert.ok(cs.roles.some(r => r.applications.some(a => a.status === 'accepted')), 'accepted application seeded');
  assert.ok(cs.roles.some(r => r.applications.some(a => a.status === 'rejected')), 'rejected application seeded');
  const invites = await (await req('GET', '/api/invitations', { user: 7 })).json();
  assert.ok(invites.length >= 1, 'pending invitation seeded');
});

test('404s for missing resources', async () => {
  assert.equal((await req('GET', '/api/users/999')).status, 404);
  assert.equal((await req('GET', '/api/projects/999')).status, 404);
  assert.equal((await req('POST', '/api/roles/999/apply', { body: {} })).status, 404);
});

const names = async (url, user) => (await (await req('GET', url, { user })).json()).map(x => x.name);

test('project search covers name, tagline, description, tags and hackathon', async () => {
  assert.deepEqual(await names('/api/projects?q=mergemate'), ['MergeMate']);
  assert.deepEqual(await names('/api/projects?q=ASL%20interpreter'), ['SignSpot']);
  assert.deepEqual(await names('/api/projects?q=sound%20sensors'), ['QuietHours']);
  assert.deepEqual(await names('/api/projects?q=observability'), ['LatencyLens']);
  assert.deepEqual(await names('/api/projects?q=ethglobal%20lisbon'), ['LatencyLens']);
  assert.deepEqual(await names('/api/projects?q=no-such-project'), []);
});

test('search treats % and _ as plain text', async () => {
  assert.deepEqual(await names('/api/projects?q=%25'), []);
  assert.deepEqual(await names('/api/projects?q=_'), []);
  assert.deepEqual(await names('/api/users?q=%25'), []);
});

test('hackathon filter ignores case and spacing, and combines with other filters', async () => {
  const expected = ['MergeMate', 'SignSpot'];
  for (const name of ['HackMIT 2025', 'hackmit  2025', 'HACKMIT2025'])
    assert.deepEqual((await names(`/api/projects?hackathon=${encodeURIComponent(name)}`)).sort(), expected, name);
  assert.deepEqual(await names('/api/projects?hackathon=TreeHacks%202026&status=active&q=library'), ['QuietHours']);
  assert.deepEqual(await names('/api/projects?hackathon=TreeHacks%202026&status=completed'), []);
});

test('hackathon options merge name variants', async () => {
  const make = (hackathon_name) => req('POST', '/api/projects', { user: 7, body: { name: 'Variant', hackathon_name } });
  await make('Montréal Hacks 2026'); await make('montréal hacks2026');
  const options = (await (await req('GET', '/api/hackathons')).json()).filter(h => /montréal/i.test(h.name));
  assert.equal(options.length, 1);
  assert.equal(options[0].projects, 2);
  assert.equal((await names(`/api/projects?hackathon=${encodeURIComponent(options[0].name)}`)).length, 2);
});

test('people can be filtered by the hackathon of their projects', async () => {
  const people = await names('/api/users?hackathon=hackmit2025');
  assert.deepEqual(people, ['Ava Chen', 'Jules Moreau', 'Sam Okafor']);
  assert.deepEqual(await names('/api/users?hackathon=hackmit2025&q=swift'), ['Sam Okafor']);
});

test('drafts stay out of search, filters and hackathon options for everyone else', async () => {
  await req('POST', '/api/projects', { user: 7, body: { name: 'Hidden Otter', visibility: 'draft', hackathon_name: 'SecretHacks 2027' } });
  const hackathon = '/api/projects?hackathon=secrethacks2027';
  for (const url of ['/api/projects?q=otter', hackathon, '/api/users?hackathon=secrethacks2027'])
    assert.deepEqual(await names(url, 1), [], url);
  assert.ok(!(await names('/api/hackathons', 1)).includes('SecretHacks 2027'));
  assert.deepEqual(await names('/api/projects?q=otter', 7), ['Hidden Otter']);
  assert.ok((await names('/api/hackathons', 7)).includes('SecretHacks 2027'));
});

test('only the owner and the applicant can read a pitch', async () => {
  const roles = async (user) => (await (await req('GET', '/api/projects/1', { user })).json()).roles;
  const pitches = (list) => list.flatMap(r => r.applications.map(a => a.applicant_id));
  assert.ok(pitches(await roles(1)).length >= 1, 'the owner sees applications');
  assert.deepEqual(pitches(await roles(3)), [3], 'an applicant sees only their own');
  assert.deepEqual(pitches(await roles(6)), [], 'others see none');
});

test('a draft project cannot be followed, joined or found by others', async () => {
  const p = await (await req('POST', '/api/projects', { user: 7, body: { name: 'Quiet', visibility: 'draft' } })).json();
  const role = await (await req('POST', `/api/projects/${p.id}/roles`, { user: 7, body: { title: 'Anyone' } })).json();
  assert.equal((await req('POST', `/api/projects/${p.id}/follow`, { user: 2 })).status, 404);
  assert.equal((await req('POST', `/api/roles/${role.id}/apply`, { user: 2, body: {} })).status, 404);
});

test('an application is decided once, and a filled role takes nobody else', async () => {
  const p = await (await req('POST', '/api/projects', { user: 6, body: { name: 'OneSeat' } })).json();
  const role = await (await req('POST', `/api/projects/${p.id}/roles`, { user: 6, body: { title: 'Dev' } })).json();
  const apply = async (user) => (await (await req('POST', `/api/roles/${role.id}/apply`, { user, body: {} })).json()).id;
  const [a, b] = [await apply(2), await apply(3)];
  const decide = (id, status) => req('PATCH', `/api/applications/${id}`, { user: 6, body: { status } });
  assert.equal((await decide(a, 'accepted')).status, 200);
  assert.equal((await decide(a, 'rejected')).status, 400);
  assert.equal((await decide(b, 'accepted')).status, 400);
  assert.equal((await decide(b, 'rejected')).status, 200);
});

test('members can leave, owners can remove members, and the role reopens', async () => {
  const p = await (await req('POST', '/api/projects', { user: 6, body: { name: 'Doors' } })).json();
  const role = await (await req('POST', `/api/projects/${p.id}/roles`, { user: 6, body: { title: 'Dev' } })).json();
  const join = async () => {
    const r = await req('POST', `/api/roles/${role.id}/apply`, { user: 2, body: {} });
    assert.equal(r.status, 201);
    await req('PATCH', `/api/applications/${(await r.json()).id}`, { user: 6, body: { status: 'accepted' } });
  };
  const detail = async () => (await req('GET', `/api/projects/${p.id}`, { user: 6 })).json();
  const remove = (target, user) => req('DELETE', `/api/projects/${p.id}/members/${target}`, { user });

  await join();
  assert.equal((await remove(2, 3)).status, 403, 'a stranger cannot remove a member');
  assert.equal((await remove(6, 2)).status, 403, 'a member cannot remove the owner');
  assert.equal((await remove(6, 6)).status, 400, 'the owner cannot leave');
  assert.equal((await remove(2, 2)).status, 200, 'a member can leave');
  let d = await detail();
  assert.equal(d.members.length, 1);
  assert.equal(d.roles[0].filled, 0);
  assert.equal((await req('POST', '/api/posts', { user: 2, body: { body: 'still here', project_id: p.id } })).status, 403);

  await join();
  assert.equal((await remove(2, 6)).status, 200, 'the owner can remove a member');
  assert.equal((await remove(2, 6)).status, 404);
  const notifs = await (await req('GET', '/api/notifications', { user: 2 })).json();
  assert.ok(notifs.some(n => n.type === 'member_removed'));
});

test('text that is too long or not text is refused with a clear message', async () => {
  let r = await req('POST', '/api/posts', { body: { body: 'x'.repeat(5001) } });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /5001 characters.*under 5000/);
  assert.equal((await req('POST', '/api/posts', { body: { body: 'x'.repeat(5000), visibility: 'draft' } })).status, 201);
  assert.equal((await req('POST', '/api/posts', { body: { body: 42 } })).status, 400);
  assert.equal((await req('PATCH', '/api/users/1', { body: { headline: 'x'.repeat(121) } })).status, 400);
  r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
  assert.equal(r.status, 400);
  assert.ok((await r.json()).error);
});

test('a project update has to name its project', async () => {
  assert.equal((await req('POST', '/api/posts', { body: { body: 'We shipped', kind: 'update' } })).status, 400);
});
