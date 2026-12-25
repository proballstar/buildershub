// Blocking, reporting, and the admin's report queue.
const REPORT_TARGETS = {
  post: { table: 'posts', author: 'author_id' },
  comment: { table: 'comments', author: 'author_id' },
  message: { table: 'messages', author: 'sender_id' },
  user: { table: 'users', author: 'id' },
  project: { table: 'projects', author: 'owner_id' },
};

function createModeration(db) {
  const areBlocked = (a, b) => Boolean(db.prepare(
    'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
  ).get(a, b, b, a));

  // SQL for "not blocked either way, and not suspended". Takes the viewer's id twice.
  const visibleAuthor = (column) => `${column} NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)
    AND ${column} NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)
    AND ${column} NOT IN (SELECT id FROM users WHERE suspended = 1)`;

  // The reported item, if this user is able to see it.
  function findTarget(type, id, meId) {
    const target = Object.hasOwn(REPORT_TARGETS, String(type)) && REPORT_TARGETS[type];
    const row = target && db.prepare(`SELECT * FROM ${target.table} WHERE id = ?`).get(id);
    if (!row) return null;
    if (type === 'message' && row.recipient_id !== meId && row.sender_id !== meId) return null;
    if (row.visibility === 'draft' && row[target.author] !== meId) return null;
    if (type === 'comment') {
      const post = db.prepare('SELECT visibility, author_id FROM posts WHERE id = ?').get(row.post_id);
      if (post.visibility === 'draft' && post.author_id !== meId) return null;
    }
    return { row, authorId: row[target.author] };
  }

  function routes(api) {
    api.get('/blocks', (req, res) => {
      res.json(db.prepare(
        `SELECT u.id, u.name, u.handle, u.avatar FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY u.name`
      ).all(req.userId));
    });

    api.post('/users/:id/block', (req, res) => {
      const target = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.id);
      if (!target) return res.status(404).json({ error: 'User not found' });
      if (target.id === req.userId) return res.status(400).json({ error: 'You cannot block yourself' });
      db.transaction(() => {
        db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?,?)').run(req.userId, target.id);
        db.prepare('DELETE FROM follows WHERE (follower_id = ? AND followee_id = ?) OR (follower_id = ? AND followee_id = ?)')
          .run(req.userId, target.id, target.id, req.userId);
        db.prepare(`DELETE FROM invitations WHERE status = 'pending' AND ((inviter_id = ? AND invitee_id = ?) OR (inviter_id = ? AND invitee_id = ?))`)
          .run(req.userId, target.id, target.id, req.userId);
      })();
      res.json({ blocked: true });
    });

    api.delete('/users/:id/block', (req, res) => {
      db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(req.userId, req.params.id);
      res.json({ blocked: false });
    });

    api.post('/reports', (req, res) => {
      const { target_type: type, target_id: id, reason } = req.body || {};
      const found = findTarget(type, Number(id), req.userId);
      if (!found) return res.status(404).json({ error: 'There is nothing to report there' });
      if (found.authorId === req.userId) return res.status(400).json({ error: 'You cannot report yourself' });
      if (!reason || !reason.trim()) return res.status(400).json({ error: 'Please say what is wrong' });
      const open = db.prepare(`SELECT 1 FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status = 'open'`).get(req.userId, type, Number(id));
      if (!open) {
        // Keep the text as it was, in case it is edited or deleted before review.
        const { body, name, tagline, headline, bio, description } = found.row;
        const snapshot = [body, name, tagline, headline, bio, description].filter(Boolean).join('\n').slice(0, 2000);
        db.prepare('INSERT INTO reports (reporter_id, target_type, target_id, author_id, snapshot, reason) VALUES (?,?,?,?,?,?)')
          .run(req.userId, type, Number(id), found.authorId, snapshot, reason.trim());
      }
      res.status(201).json({ ok: true });
    });

    const adminOnly = (req, res, next) => (req.isAdmin ? next() : res.status(403).json({ error: 'Admins only' }));
    const person = (id) => db.prepare('SELECT id, name, handle, avatar, suspended FROM users WHERE id = ?').get(id);

    api.get('/admin/reports', adminOnly, (req, res) => {
      res.json(db.prepare(`SELECT * FROM reports WHERE status = 'open' ORDER BY id`).all()
        .map((r) => ({ ...r, reporter: person(r.reporter_id), author: person(r.author_id) })));
    });

    // dismiss: no action. remove: delete the post or comment. suspend: lock the author out and hide them.
    api.post('/admin/reports/:id', adminOnly, (req, res) => {
      const report = db.prepare(`SELECT * FROM reports WHERE id = ? AND status = 'open'`).get(req.params.id);
      if (!report) return res.status(404).json({ error: 'Report not found' });
      const { action } = req.body || {};
      if (!['dismiss', 'remove', 'suspend'].includes(action)) return res.status(400).json({ error: 'Unknown action' });
      if (action === 'remove' && !['post', 'comment'].includes(report.target_type))
        return res.status(400).json({ error: 'Only posts and comments can be removed' });
      if (action === 'suspend' && person(report.author_id).id === req.userId)
        return res.status(400).json({ error: 'You cannot suspend yourself' });
      db.transaction(() => {
        if (action === 'remove') {
          if (report.target_type === 'post') db.prepare('DELETE FROM comments WHERE post_id = ?').run(report.target_id);
          db.prepare(`DELETE FROM ${REPORT_TARGETS[report.target_type].table} WHERE id = ?`).run(report.target_id);
        }
        if (action === 'suspend') {
          db.prepare('UPDATE users SET suspended = 1 WHERE id = ?').run(report.author_id);
          db.prepare('DELETE FROM sessions WHERE user_id = ?').run(report.author_id);
        }
        db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(action === 'dismiss' ? 'dismissed' : 'actioned', report.id);
      })();
      res.json({ ok: true });
    });
  }

  return { areBlocked, visibleAuthor, routes };
}

module.exports = { createModeration };
