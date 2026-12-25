const express = require('express');
const { createAuth } = require('./auth');
const { createModeration } = require('./moderation');

const AVAILABILITY = ['hackathons', 'projects', 'both', 'unavailable'];
const STATUSES = ['active', 'recruiting', 'paused', 'completed'];
const ORIGINS = ['hackathon', 'side_project', 'coursework', 'startup'];
const VISIBILITIES = ['public', 'draft'];
const POST_KINDS = ['post', 'teammates', 'update', 'launch'];

// Longest text accepted per field, whichever request it arrives in.
const MAX_LENGTH = {
  name: 80, headline: 120, bio: 1000, skills: 300, location: 100,
  tagline: 160, description: 5000, tags: 200, hackathon_name: 100,
  title: 100, role_title: 80, pitch: 2000, message: 1000,
  body: 5000, link_label: 120,
  github_url: 500, devpost_url: 500, discord_url: 500, link_url: 500,
  email: 200, handle: 20, reason: 1000,
};

// What the forms call each field, for error messages.
const LABEL = {
  handle: 'username', body: 'text', bio: 'bio', hackathon_name: 'hackathon name', link_label: 'link text', link_url: 'link',
  github_url: 'GitHub link', devpost_url: 'Devpost link', discord_url: 'Discord link', title: 'role', role_title: 'role',
};

// Readable without an account, so a project page can be shared. Everything else needs a login.
const PUBLIC_PAGES = /^\/(feed|hackathons|projects(\/\d+)?|users(\/\d+)?)$/;

// Builds the API router.
function createApi(db, { demo = false } = {}) {
  const api = express.Router();
  api.use(express.json());
  api.use((req, res, next) => {
    for (const [field, max] of Object.entries(MAX_LENGTH)) {
      const value = req.body?.[field];
      if (value === undefined || value === null) continue;
      const label = LABEL[field] || field;
      if (typeof value !== 'string') return res.status(400).json({ error: `The ${label} must be text` });
      if (value.length > max) return res.status(400).json({ error: `The ${label} is too long (${value.length} characters). Keep it under ${max}.` });
    }
    next();
  });

  // 0 for visitors who aren't logged in, which matches no user.
  const me = (req) => req.userId;

  const auth = createAuth(db, { demo });
  const { areBlocked, visibleAuthor, routes: moderationRoutes } = createModeration(db);
  api.use(auth.loadUser);
  auth.routes(api);
  api.use((req, res, next) => {
    if (req.userId || (req.method === 'GET' && PUBLIC_PAGES.test(req.path))) return next();
    res.status(401).json({ error: 'Please log in first' });
  });
  moderationRoutes(api);

  const userCols = 'id, handle, name, headline, bio, skills, location, github_url, availability';
  const getUser = db.prepare(`SELECT ${userCols} FROM users WHERE id = ?`);
  const getActiveUser = db.prepare(`SELECT ${userCols} FROM users WHERE id = ? AND suspended = 0`);

  // A user this person may see and contact: not suspended, not blocked either way.
  function findUser(id, meId) {
    const u = getActiveUser.get(id);
    return u && !areBlocked(u.id, meId) ? u : undefined;
  }

  function validUrl(u) {
    if (!u) return true;
    try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; }
  }
  function badUrls(obj, fields) {
    const bad = fields.filter(f => !validUrl(obj[f]));
    return bad.length ? `The ${bad.map((f) => LABEL[f]).join(' and ')} must start with http:// or https://` : null;
  }

  // A project this user may see, or undefined. Someone else's draft or a suspended
  // owner's project counts as missing.
  function findProject(id, meId) {
    const p = db.prepare('SELECT p.* FROM projects p JOIN users u ON u.id = p.owner_id WHERE p.id = ? AND u.suspended = 0').get(id);
    return p && (p.visibility === 'public' || p.owner_id === meId) ? p : undefined;
  }

  function notify(userId, actorId, type, text, href) {
    if (userId === actorId || areBlocked(userId, actorId)) return;
    db.prepare('INSERT INTO notifications (user_id, actor_id, type, text, href) VALUES (?,?,?,?,?)')
      .run(userId, actorId, type, text, href || '');
  }

  function postWithAuthor(row, meId) {
    const author = getUser.get(row.author_id);
    const project = row.project_id
      ? db.prepare('SELECT id, name, status FROM projects WHERE id = ?').get(row.project_id) : null;
    const comments = db.prepare(`SELECT * FROM comments WHERE post_id = ? AND ${visibleAuthor('author_id')} ORDER BY created_at ASC, id ASC`).all(row.id, meId, meId)
      .map(c => ({ ...c, author: getUser.get(c.author_id), is_mine: c.author_id === meId }));
    return { ...row, author, project, comments, is_mine: row.author_id === meId };
  }

  function projectSummary(p, meId) {
    const members = db.prepare(
      `SELECT pm.role AS member_role, u.* FROM project_members pm JOIN users u ON u.id = pm.user_id WHERE pm.project_id = ?`
    ).all(p.id).map(({ member_role, ...u }) => ({ role: member_role, user: { id: u.id, handle: u.handle, name: u.name } }));
    const openRoles = db.prepare('SELECT * FROM open_roles WHERE project_id = ? AND filled = 0').all(p.id);
    const followerCount = db.prepare('SELECT COUNT(*) c FROM project_follows WHERE project_id = ?').get(p.id).c;
    const isFollowing = !!db.prepare('SELECT 1 FROM project_follows WHERE user_id = ? AND project_id = ?').get(meId, p.id);
    return {
      ...p, owner: getUser.get(p.owner_id), members, open_roles: openRoles,
      follower_count: followerCount, is_following: isFollowing,
      is_member: members.some(m => m.user.id === meId), is_owner: p.owner_id === meId,
    };
  }

  // Search text goes into LIKE, so its own wildcards must match literally.
  const like = (q) => `%${String(q).trim().replace(/[\\%_]/g, '\\$&')}%`;
  const matchAny = (cols) => `(${cols.map(c => `lower(${c}) LIKE lower(?) ESCAPE '\\'`).join(' OR ')})`;

  // "HackMIT 2025", "hackmit  2025" and "HackMIT2025" are the same event.
  const hackathonKey = (value) => `lower(replace(${value}, ' ', ''))`;

  // ---- Users & follows ----
  api.get('/users', (req, res) => {
    const meId = me(req);
    const cols = ['name', 'handle', 'skills', 'headline'];
    let sql = `SELECT ${userCols} FROM users WHERE ${matchAny(cols)} AND ${visibleAuthor('id')}`;
    const args = [...cols.map(() => like(req.query.q || '')), meId, meId];
    if (req.query.availability) { sql += ' AND availability = ?'; args.push(req.query.availability); }
    if (req.query.hackathon) {
      sql += ` AND id IN (SELECT pm.user_id FROM project_members pm JOIN projects p ON p.id = pm.project_id
        WHERE (p.visibility = 'public' OR p.owner_id = ?) AND ${hackathonKey('p.hackathon_name')} = ${hackathonKey('?')})`;
      args.push(meId, req.query.hackathon);
    }
    const rows = db.prepare(sql + ' ORDER BY name').all(...args);
    const following = new Set(db.prepare('SELECT followee_id FROM follows WHERE follower_id = ?').all(meId).map(r => r.followee_id));
    res.json(rows.map(u => ({ ...u, is_following: following.has(u.id), is_me: u.id === meId })));
  });

  api.get('/users/:id', (req, res) => {
    const u = findUser(req.params.id, me(req));
    if (!u) return res.status(404).json({ error: 'User not found' });
    const meId = me(req);
    const followers = db.prepare('SELECT COUNT(*) c FROM follows WHERE followee_id = ?').get(u.id).c;
    const following = db.prepare('SELECT COUNT(*) c FROM follows WHERE follower_id = ?').get(u.id).c;
    const isFollowing = !!db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(meId, u.id);
    // Drafts are private: only shown to their author.
    const posts = db.prepare(
      `SELECT * FROM posts WHERE author_id = ? AND (visibility = 'public' OR author_id = ?) ORDER BY created_at DESC`
    ).all(u.id, meId).map(p => postWithAuthor(p, meId));
    const projects = db.prepare(
      `SELECT DISTINCT p.* FROM projects p LEFT JOIN project_members pm ON pm.project_id = p.id
       WHERE (p.owner_id = ? OR pm.user_id = ?) AND (p.visibility = 'public' OR p.owner_id = ?)
       ORDER BY p.created_at DESC`
    ).all(u.id, u.id, meId).map(p => projectSummary(p, meId));
    res.json({ ...u, followers, following, is_following: isFollowing, is_me: u.id === meId, posts, projects });
  });

  api.patch('/users/:id', (req, res) => {
    const meId = me(req);
    if (Number(req.params.id) !== meId) return res.status(403).json({ error: 'You can only edit your own profile' });
    const cur = getUser.get(meId);
    const b = { ...cur, ...req.body };
    if (!b.name || !String(b.name).trim()) return res.status(400).json({ error: 'Name is required' });
    if (!AVAILABILITY.includes(b.availability)) return res.status(400).json({ error: 'Invalid availability' });
    const urlErr = badUrls(b, ['github_url']);
    if (urlErr) return res.status(400).json({ error: urlErr });
    db.prepare(`UPDATE users SET name=?, headline=?, bio=?, skills=?, location=?, github_url=?, availability=? WHERE id=?`)
      .run(String(b.name).trim(), b.headline || '', b.bio || '', b.skills || '', b.location || '', b.github_url || '', b.availability, meId);
    res.json(getUser.get(meId));
  });

  api.post('/users/:id/follow', (req, res) => {
    const meId = me(req);
    const target = findUser(req.params.id, meId);
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (target.id === meId) return res.status(400).json({ error: 'You cannot follow yourself' });
    const existing = db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(meId, target.id);
    if (existing) {
      db.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').run(meId, target.id);
      return res.json({ following: false });
    }
    db.prepare('INSERT INTO follows (follower_id, followee_id) VALUES (?,?)').run(meId, target.id);
    const actor = getUser.get(meId);
    notify(target.id, meId, 'follow', `${actor.name} started following you`, `#/users/${meId}`);
    res.json({ following: true });
  });

  // ---- Feed & posts ----
  api.get('/feed', (req, res) => {
    const meId = me(req);
    const rows = db.prepare(
      `SELECT * FROM posts WHERE (visibility = 'public' OR author_id = ?) AND ${visibleAuthor('author_id')} ORDER BY created_at DESC, id DESC LIMIT 100`
    ).all(meId, meId, meId);
    res.json(rows.map(p => postWithAuthor(p, meId)));
  });

  function validatePost(b, meId) {
    if (!b.body || !b.body.trim()) return { code: 400, msg: 'Write something before posting.' };
    if (!POST_KINDS.includes(b.kind)) return { code: 400, msg: 'Invalid post kind' };
    if (b.visibility && !VISIBILITIES.includes(b.visibility)) return { code: 400, msg: 'Invalid visibility' };
    if (!validUrl(b.link_url)) return { code: 400, msg: 'The link must start with http:// or https://' };
    if (b.project_id) {
      const member = db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(b.project_id, meId);
      if (!member) return { code: 403, msg: 'Only project members can post updates' };
    }
    return null;
  }

  api.post('/posts', (req, res) => {
    const meId = me(req);
    const b = { kind: 'post', visibility: 'public', link_url: '', link_label: '', project_id: null, ...(req.body || {}) };
    const err = validatePost(b, meId);
    if (err) return res.status(err.code).json({ error: err.msg });
    if (b.kind === 'update' && !b.project_id) return res.status(400).json({ error: 'Pick the project this update is about.' });
    const info = db.prepare('INSERT INTO posts (author_id, project_id, kind, visibility, body, link_url, link_label) VALUES (?,?,?,?,?,?,?)')
      .run(meId, b.project_id, b.kind, b.visibility, b.body.trim(), b.link_url, b.link_label);
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(info.lastInsertRowid);
    // Fan out project updates to project followers.
    if (b.project_id && b.visibility === 'public') {
      const proj = db.prepare('SELECT * FROM projects WHERE id = ?').get(b.project_id);
      const followers = db.prepare('SELECT user_id FROM project_follows WHERE project_id = ?').all(b.project_id);
      for (const f of followers) notify(f.user_id, meId, 'project_update', `New update on ${proj.name}`, `#/projects/${proj.id}`);
    }
    res.status(201).json(postWithAuthor(post, meId));
  });

  api.patch('/posts/:id', (req, res) => {
    const meId = me(req);
    const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Post not found' });
    if (p.author_id !== meId) return res.status(403).json({ error: 'You can only edit your own posts' });
    const b = { ...p, ...(req.body || {}) };
    const err = validatePost(b, meId);
    if (err) return res.status(err.code).json({ error: err.msg });
    db.prepare('UPDATE posts SET body=?, link_url=?, link_label=?, visibility=? WHERE id=?')
      .run(b.body.trim(), b.link_url || '', b.link_label || '', b.visibility, p.id);
    res.json(postWithAuthor(db.prepare('SELECT * FROM posts WHERE id = ?').get(p.id), meId));
  });

  api.delete('/posts/:id', (req, res) => {
    const meId = me(req);
    const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Post not found' });
    if (p.author_id !== meId) return res.status(403).json({ error: 'You can only delete your own posts' });
    db.prepare('DELETE FROM comments WHERE post_id = ?').run(p.id);
    db.prepare('DELETE FROM posts WHERE id = ?').run(p.id);
    res.json({ ok: true });
  });

  // ---- Comments ----
  api.post('/posts/:id/comments', (req, res) => {
    const meId = me(req);
    const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Post not found' });
    if ((p.visibility === 'draft' && p.author_id !== meId) || areBlocked(p.author_id, meId)) return res.status(404).json({ error: 'Post not found' });
    const { body } = req.body || {};
    if (!body || !body.trim()) return res.status(400).json({ error: 'Write a comment before posting.' });
    const info = db.prepare('INSERT INTO comments (post_id, author_id, body) VALUES (?,?,?)').run(p.id, meId, body.trim());
    const actor = getUser.get(meId);
    notify(p.author_id, meId, 'comment', `${actor.name} commented on your post`, '#/feed');
    const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ ...c, author: getUser.get(c.author_id), is_mine: true });
  });

  api.patch('/comments/:id', (req, res) => {
    const meId = me(req);
    const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Comment not found' });
    if (c.author_id !== meId) return res.status(403).json({ error: 'You can only edit your own comments' });
    const { body } = req.body || {};
    if (!body || !body.trim()) return res.status(400).json({ error: 'Write a comment before posting.' });
    db.prepare('UPDATE comments SET body = ? WHERE id = ?').run(body.trim(), c.id);
    res.json({ ...db.prepare('SELECT * FROM comments WHERE id = ?').get(c.id), author: getUser.get(meId), is_mine: true });
  });

  api.delete('/comments/:id', (req, res) => {
    const meId = me(req);
    const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Comment not found' });
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(c.post_id);
    // Comment author or the post's author may delete.
    if (c.author_id !== meId && post.author_id !== meId) return res.status(403).json({ error: 'Not allowed to delete this comment' });
    db.prepare('DELETE FROM comments WHERE id = ?').run(c.id);
    res.json({ ok: true });
  });

  // ---- Projects ----
  api.get('/projects', (req, res) => {
    const meId = me(req);
    let sql = `SELECT * FROM projects WHERE (visibility = 'public' OR owner_id = ?) AND owner_id NOT IN (SELECT id FROM users WHERE suspended = 1)`;
    const args = [meId];
    if (req.query.status) { sql += ' AND status = ?'; args.push(req.query.status); }
    if (req.query.origin) { sql += ' AND origin = ?'; args.push(req.query.origin); }
    if (req.query.hackathon) { sql += ` AND ${hackathonKey('hackathon_name')} = ${hackathonKey('?')}`; args.push(req.query.hackathon); }
    if (req.query.q) {
      const cols = ['name', 'tagline', 'description', 'tags', 'hackathon_name'];
      sql += ` AND ${matchAny(cols)}`;
      args.push(...cols.map(() => like(req.query.q)));
    }
    sql += ' ORDER BY created_at DESC';
    res.json(db.prepare(sql).all(...args).map(p => projectSummary(p, meId)));
  });

  // Filter options: hackathon names already on projects, with name variants merged.
  api.get('/hackathons', (req, res) => {
    res.json(db.prepare(
      `SELECT MIN(hackathon_name) AS name, COUNT(*) AS projects FROM projects
       WHERE trim(hackathon_name) <> '' AND (visibility = 'public' OR owner_id = ?)
       GROUP BY ${hackathonKey('hackathon_name')} ORDER BY name`
    ).all(me(req)));
  });

  api.get('/projects/:id', (req, res) => {
    const meId = me(req);
    const p = findProject(req.params.id, meId);
    if (!p) return res.status(404).json({ error: 'Project not found' });
    const summary = projectSummary(p, meId);
    const updates = db.prepare(
      `SELECT * FROM posts WHERE project_id = ? AND (visibility = 'public' OR author_id = ?) AND ${visibleAuthor('author_id')} ORDER BY created_at DESC`
    ).all(p.id, meId, meId, meId).map(x => postWithAuthor(x, meId));
    const allRoles = db.prepare('SELECT * FROM open_roles WHERE project_id = ?').all(p.id).map(role => {
      // Pitches are private: the owner sees them all, everyone else only their own.
      const apps = db.prepare('SELECT * FROM applications WHERE role_id = ? AND (applicant_id = ? OR ?) ORDER BY created_at DESC')
        .all(role.id, meId, p.owner_id === meId ? 1 : 0)
        .map(a => ({ ...a, applicant: getUser.get(a.applicant_id) }));
      return { ...role, applications: apps, my_application: apps.find(a => a.applicant_id === meId) || null };
    });
    const invitations = p.owner_id === meId
      ? db.prepare('SELECT * FROM invitations WHERE project_id = ? ORDER BY created_at DESC').all(p.id)
          .map(i => ({ ...i, invitee: getUser.get(i.invitee_id) }))
      : [];
    res.json({ ...summary, roles: allRoles, updates, invitations });
  });

  function validateProject(b) {
    if (!b.name || !String(b.name).trim()) return 'Project name is required';
    if (!STATUSES.includes(b.status)) return 'Invalid status';
    if (!ORIGINS.includes(b.origin)) return 'Invalid origin type';
    if (!VISIBILITIES.includes(b.visibility)) return 'Invalid visibility';
    return badUrls(b, ['github_url', 'devpost_url', 'discord_url']);
  }

  api.post('/projects', (req, res) => {
    const meId = me(req);
    const b = { tagline: '', description: '', tags: '', github_url: '', devpost_url: '', discord_url: '', hackathon_name: '', status: 'active', origin: 'hackathon', visibility: 'public', ...(req.body || {}) };
    const err = validateProject(b);
    if (err) return res.status(400).json({ error: err });
    const info = db.prepare(
      `INSERT INTO projects (owner_id,name,tagline,description,status,origin,visibility,tags,github_url,devpost_url,discord_url,hackathon_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(meId, b.name.trim(), b.tagline, b.description, b.status, b.origin, b.visibility, b.tags, b.github_url, b.devpost_url, b.discord_url, b.hackathon_name);
    db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?,?,?)').run(info.lastInsertRowid, meId, 'Founder');
    res.status(201).json(projectSummary(db.prepare('SELECT * FROM projects WHERE id = ?').get(info.lastInsertRowid), meId));
  });

  api.patch('/projects/:id', (req, res) => {
    const meId = me(req);
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Project not found' });
    if (p.owner_id !== meId) return res.status(403).json({ error: 'Only the owner can update the project' });
    const b = { ...p, ...(req.body || {}) };
    const err = validateProject(b);
    if (err) return res.status(400).json({ error: err });
    db.prepare(`UPDATE projects SET name=?, tagline=?, description=?, status=?, origin=?, visibility=?, tags=?, github_url=?, devpost_url=?, discord_url=?, hackathon_name=? WHERE id=?`)
      .run(b.name.trim(), b.tagline, b.description, b.status, b.origin, b.visibility, b.tags, b.github_url, b.devpost_url, b.discord_url, b.hackathon_name, p.id);
    res.json(projectSummary(db.prepare('SELECT * FROM projects WHERE id = ?').get(p.id), meId));
  });

  api.delete('/projects/:id', (req, res) => {
    const meId = me(req);
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Project not found' });
    if (p.owner_id !== meId) return res.status(403).json({ error: 'Only the owner can delete the project' });
    const del = db.transaction(() => {
      const postIds = db.prepare('SELECT id FROM posts WHERE project_id = ?').all(p.id).map(r => r.id);
      for (const id of postIds) db.prepare('DELETE FROM comments WHERE post_id = ?').run(id);
      db.prepare('DELETE FROM posts WHERE project_id = ?').run(p.id);
      db.prepare(`DELETE FROM applications WHERE role_id IN (SELECT id FROM open_roles WHERE project_id = ?)`).run(p.id);
      db.prepare('DELETE FROM open_roles WHERE project_id = ?').run(p.id);
      db.prepare('DELETE FROM invitations WHERE project_id = ?').run(p.id);
      db.prepare('DELETE FROM project_follows WHERE project_id = ?').run(p.id);
      db.prepare('DELETE FROM project_members WHERE project_id = ?').run(p.id);
      db.prepare('DELETE FROM projects WHERE id = ?').run(p.id);
    });
    del();
    res.json({ ok: true });
  });

  api.post('/projects/:id/follow', (req, res) => {
    const meId = me(req);
    const p = findProject(req.params.id, meId);
    if (!p) return res.status(404).json({ error: 'Project not found' });
    const existing = db.prepare('SELECT 1 FROM project_follows WHERE user_id = ? AND project_id = ?').get(meId, p.id);
    if (existing) {
      db.prepare('DELETE FROM project_follows WHERE user_id = ? AND project_id = ?').run(meId, p.id);
      return res.json({ following: false });
    }
    db.prepare('INSERT INTO project_follows (user_id, project_id) VALUES (?,?)').run(meId, p.id);
    res.json({ following: true });
  });

  api.post('/projects/:id/roles', (req, res) => {
    const meId = me(req);
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Project not found' });
    if (p.owner_id !== meId) return res.status(403).json({ error: 'Only the owner can add roles' });
    const { title, description = '' } = req.body || {};
    if (!title || !title.trim()) return res.status(400).json({ error: 'Enter a name for the role.' });
    const info = db.prepare('INSERT INTO open_roles (project_id, title, description) VALUES (?,?,?)').run(p.id, title.trim(), description);
    res.status(201).json(db.prepare('SELECT * FROM open_roles WHERE id = ?').get(info.lastInsertRowid));
  });

  // ---- Team ----
  // Members remove themselves (leave); the owner can remove anyone else.
  api.delete('/projects/:id/members/:userId', (req, res) => {
    const meId = me(req);
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    const userId = Number(req.params.userId);
    const isMember = p && db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, userId);
    if (!isMember) return res.status(404).json({ error: 'Team member not found' });
    if (userId !== meId && p.owner_id !== meId) return res.status(403).json({ error: 'Only the owner can remove people' });
    if (userId === p.owner_id) return res.status(400).json({ error: 'The owner cannot leave the project. You can delete it instead.' });

    db.transaction(() => {
      db.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').run(p.id, userId);
      // Their role is free again, and dropping the old application lets them reapply.
      const accepted = `SELECT a.role_id FROM applications a JOIN open_roles r ON r.id = a.role_id
        WHERE r.project_id = ? AND a.applicant_id = ? AND a.status = 'accepted'`;
      if (p.status !== 'completed') db.prepare(`UPDATE open_roles SET filled = 0 WHERE id IN (${accepted})`).run(p.id, userId);
      db.prepare(`DELETE FROM applications WHERE applicant_id = ? AND role_id IN (${accepted})`).run(userId, p.id, userId);
      if (userId === meId) notify(p.owner_id, meId, 'member_left', `${getUser.get(meId).name} left ${p.name}`, `#/projects/${p.id}`);
      else notify(userId, meId, 'member_removed', `You were removed from ${p.name}`, '#/projects');
    })();
    res.json({ ok: true });
  });

  function roleOwnerGuard(req, res) {
    const role = db.prepare('SELECT * FROM open_roles WHERE id = ?').get(req.params.id);
    if (!role) { res.status(404).json({ error: 'Role not found' }); return null; }
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(role.project_id);
    if (p.owner_id !== me(req)) { res.status(403).json({ error: 'Only the project owner can manage roles' }); return null; }
    return { role, project: p };
  }

  api.patch('/roles/:id', (req, res) => {
    const ctx = roleOwnerGuard(req, res);
    if (!ctx) return;
    const b = { ...ctx.role, ...(req.body || {}) };
    if (!b.title || !b.title.trim()) return res.status(400).json({ error: 'Enter a name for the role.' });
    db.prepare('UPDATE open_roles SET title=?, description=?, filled=? WHERE id=?')
      .run(b.title.trim(), b.description || '', b.filled ? 1 : 0, ctx.role.id);
    res.json(db.prepare('SELECT * FROM open_roles WHERE id = ?').get(ctx.role.id));
  });

  api.delete('/roles/:id', (req, res) => {
    const ctx = roleOwnerGuard(req, res);
    if (!ctx) return;
    db.prepare('DELETE FROM applications WHERE role_id = ?').run(ctx.role.id);
    db.prepare('DELETE FROM open_roles WHERE id = ?').run(ctx.role.id);
    res.json({ ok: true });
  });

  // ---- Applications ----
  api.post('/roles/:id/apply', (req, res) => {
    const meId = me(req);
    const role = db.prepare('SELECT * FROM open_roles WHERE id = ?').get(req.params.id);
    const p = role && findProject(role.project_id, meId);
    if (!p) return res.status(404).json({ error: 'Role not found' });
    if (role.filled) return res.status(400).json({ error: 'This role has been filled' });
    if (p.owner_id === meId) return res.status(400).json({ error: 'You cannot apply to your own project' });
    if (areBlocked(p.owner_id, meId)) return res.status(404).json({ error: 'Role not found' });
    const isMember = db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, meId);
    if (isMember) return res.status(400).json({ error: 'You are already on this team' });
    const dup = db.prepare('SELECT 1 FROM applications WHERE role_id = ? AND applicant_id = ?').get(role.id, meId);
    if (dup) return res.status(409).json({ error: 'You already applied to this role' });
    const { pitch = '' } = req.body || {};
    const info = db.prepare('INSERT INTO applications (role_id, applicant_id, pitch) VALUES (?,?,?)').run(role.id, meId, pitch);
    const actor = getUser.get(meId);
    notify(p.owner_id, meId, 'application', `${actor.name} applied to ${role.title} on ${p.name}`, `#/projects/${p.id}`);
    res.status(201).json(db.prepare('SELECT * FROM applications WHERE id = ?').get(info.lastInsertRowid));
  });

  api.patch('/applications/:id', (req, res) => {
    const meId = me(req);
    const app = db.prepare('SELECT * FROM applications WHERE id = ?').get(req.params.id);
    if (!app) return res.status(404).json({ error: 'Application not found' });
    const role = db.prepare('SELECT * FROM open_roles WHERE id = ?').get(app.role_id);
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(role.project_id);
    if (p.owner_id !== meId) return res.status(403).json({ error: 'Only the project owner can decide applications' });
    const { status } = req.body || {};
    if (!['accepted', 'rejected'].includes(status)) return res.status(400).json({ error: 'Status must be accepted or rejected' });
    if (app.status !== 'pending') return res.status(400).json({ error: 'This application has already been decided' });
    if (status === 'accepted' && role.filled) return res.status(400).json({ error: 'This role has been filled' });
    db.transaction(() => {
      db.prepare('UPDATE applications SET status = ? WHERE id = ?').run(status, app.id);
      if (status === 'accepted') {
        db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id, role) VALUES (?,?,?)').run(p.id, app.applicant_id, role.title);
        db.prepare('UPDATE open_roles SET filled = 1 WHERE id = ?').run(role.id);
      }
    })();
    notify(app.applicant_id, meId, 'application_decision',
      `Your application for ${role.title} on ${p.name} was ${status === 'accepted' ? 'accepted' : 'declined'}`, `#/projects/${p.id}`);
    res.json(db.prepare('SELECT * FROM applications WHERE id = ?').get(app.id));
  });

  // Withdraw own pending application.
  api.delete('/applications/:id', (req, res) => {
    const meId = me(req);
    const app = db.prepare('SELECT * FROM applications WHERE id = ?').get(req.params.id);
    if (!app) return res.status(404).json({ error: 'Application not found' });
    if (app.applicant_id !== meId) return res.status(403).json({ error: 'You can only withdraw your own application' });
    if (app.status !== 'pending') return res.status(400).json({ error: 'Only pending applications can be withdrawn' });
    db.prepare('DELETE FROM applications WHERE id = ?').run(app.id);
    res.json({ ok: true });
  });

  // ---- Invitations ----
  api.post('/projects/:id/invite', (req, res) => {
    const meId = me(req);
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Project not found' });
    if (p.owner_id !== meId) return res.status(403).json({ error: 'Only the owner can invite people' });
    const { user_id, role_title = 'Member', message = '' } = req.body || {};
    const invitee = findUser(user_id, meId);
    if (!invitee) return res.status(404).json({ error: 'User not found' });
    if (invitee.id === meId) return res.status(400).json({ error: 'You cannot invite yourself' });
    if (db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, invitee.id))
      return res.status(400).json({ error: `${invitee.name} is already on the team` });
    if (db.prepare(`SELECT 1 FROM invitations WHERE project_id = ? AND invitee_id = ? AND status = 'pending'`).get(p.id, invitee.id))
      return res.status(409).json({ error: `${invitee.name} already has a pending invitation` });
    db.prepare('DELETE FROM invitations WHERE project_id = ? AND invitee_id = ?').run(p.id, invitee.id);
    const info = db.prepare('INSERT INTO invitations (project_id, inviter_id, invitee_id, role_title, message) VALUES (?,?,?,?,?)')
      .run(p.id, meId, invitee.id, role_title.trim() || 'Member', message);
    const actor = getUser.get(meId);
    notify(invitee.id, meId, 'invitation', `${actor.name} invited you to join ${p.name} as ${role_title}`, '#/notifications');
    res.status(201).json({ ...db.prepare('SELECT * FROM invitations WHERE id = ?').get(info.lastInsertRowid), invitee });
  });

  api.get('/invitations', (req, res) => {
    const meId = me(req);
    const rows = db.prepare(`SELECT * FROM invitations WHERE invitee_id = ? AND status = 'pending' ORDER BY created_at DESC`).all(meId);
    res.json(rows.map(i => ({
      ...i,
      inviter: getUser.get(i.inviter_id),
      project: db.prepare('SELECT id, name, tagline, status FROM projects WHERE id = ?').get(i.project_id),
    })));
  });

  api.patch('/invitations/:id', (req, res) => {
    const meId = me(req);
    const inv = db.prepare('SELECT * FROM invitations WHERE id = ?').get(req.params.id);
    if (!inv) return res.status(404).json({ error: 'Invitation not found' });
    if (inv.invitee_id !== meId) return res.status(403).json({ error: 'This invitation is not for you' });
    if (inv.status !== 'pending') return res.status(400).json({ error: 'Invitation already decided' });
    const { status } = req.body || {};
    if (!['accepted', 'declined'].includes(status)) return res.status(400).json({ error: 'Status must be accepted or declined' });
    db.prepare('UPDATE invitations SET status = ? WHERE id = ?').run(status, inv.id);
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(inv.project_id);
    if (status === 'accepted') {
      db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id, role) VALUES (?,?,?)').run(p.id, meId, inv.role_title);
    }
    const actor = getUser.get(meId);
    notify(inv.inviter_id, meId, 'invitation_decision', `${actor.name} ${status} your invitation to ${p.name}`, `#/projects/${p.id}`);
    res.json(db.prepare('SELECT * FROM invitations WHERE id = ?').get(inv.id));
  });

  // ---- Messages ----
  api.get('/messages', (req, res) => {
    const meId = me(req);
    const rows = db.prepare(
      `SELECT m.* FROM messages m WHERE m.sender_id = ? OR m.recipient_id = ? ORDER BY m.created_at DESC, m.id DESC`
    ).all(meId, meId);
    const threads = new Map();
    for (const m of rows) {
      if (areBlocked(m.sender_id, m.recipient_id)) continue;
      const other = m.sender_id === meId ? m.recipient_id : m.sender_id;
      if (!threads.has(other)) threads.set(other, { user: getUser.get(other), last: m, unread: 0 });
      if (m.recipient_id === meId && !m.read) threads.get(other).unread++;
    }
    res.json([...threads.values()]);
  });

  api.get('/messages/:otherId', (req, res) => {
    const meId = me(req);
    const other = findUser(req.params.otherId, meId);
    if (!other) return res.status(404).json({ error: 'User not found' });
    db.prepare('UPDATE messages SET read = 1 WHERE sender_id = ? AND recipient_id = ?').run(other.id, meId);
    const rows = db.prepare(
      `SELECT * FROM messages WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
       ORDER BY created_at ASC, id ASC`
    ).all(meId, other.id, other.id, meId);
    res.json({ user: other, messages: rows });
  });

  api.post('/messages/:otherId', (req, res) => {
    const meId = me(req);
    const other = findUser(req.params.otherId, meId);
    if (!other) return res.status(404).json({ error: 'User not found' });
    if (other.id === meId) return res.status(400).json({ error: 'You cannot message yourself' });
    const { body } = req.body || {};
    if (!body || !body.trim()) return res.status(400).json({ error: 'Write a message before sending.' });
    const info = db.prepare('INSERT INTO messages (sender_id, recipient_id, body) VALUES (?,?,?)').run(meId, other.id, body.trim());
    const actor = getUser.get(meId);
    notify(other.id, meId, 'message', `New message from ${actor.name}`, `#/messages/${meId}`);
    res.status(201).json(db.prepare('SELECT * FROM messages WHERE id = ?').get(info.lastInsertRowid));
  });

  // ---- Notifications ----
  api.get('/notifications', (req, res) => {
    const meId = me(req);
    res.json(db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC').all(meId)
      .map(n => ({ ...n, actor: n.actor_id ? getUser.get(n.actor_id) : null })));
  });

  api.post('/notifications/read', (req, res) => {
    db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(me(req));
    res.json({ ok: true });
  });

  api.get('/badges', (req, res) => {
    const meId = me(req);
    const notifs = db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read = 0').get(meId).c;
    const msgs = db.prepare(`SELECT COUNT(*) c FROM messages WHERE recipient_id = ? AND read = 0 AND ${visibleAuthor('sender_id')}`).get(meId, meId, meId).c;
    const invites = db.prepare(`SELECT COUNT(*) c FROM invitations WHERE invitee_id = ? AND status = 'pending'`).get(meId).c;
    res.json({ notifications: notifs + invites, messages: msgs });
  });

  api.use((req, res) => res.status(404).json({ error: 'Not found' }));
  // Express recognises error handlers by their four arguments.
  api.use((err, req, res, next) => {
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'We could not read that request. Check what you entered and try again.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
  });
  return api;
}

module.exports = { createApi };
