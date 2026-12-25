// Account tasks for whoever runs the server. There is no in-app way to become
// an admin, because sign-up emails are not verified.
//   npm run admin -- grant <username>
//   npm run admin -- revoke <username>
//   npm run admin -- unsuspend <username>
//   npm run admin -- new-password <username>
const crypto = require('crypto');
const { createDb } = require('./db');
const { hashPassword } = require('./auth');

async function run([command, handle]) {
  const db = createDb();
  const user = handle && db.prepare('SELECT id, name, email FROM users WHERE handle = ?').get(handle.toLowerCase());
  if (!user) throw new Error(handle ? `No user called ${handle}` : 'Usage: npm run admin -- grant|revoke|unsuspend|new-password <username>');
  if (command === 'grant' || command === 'revoke') {
    db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(command === 'grant' ? 1 : 0, user.id);
    return `${user.name} is ${command === 'grant' ? 'now' : 'no longer'} an admin`;
  }
  if (command === 'unsuspend') {
    db.prepare('UPDATE users SET suspended = 0 WHERE id = ?').run(user.id);
    return `${user.name} can log in again`;
  }
  if (command === 'new-password') {
    if (!user.email) throw new Error(`${user.name} is a demo account without a login`);
    const password = crypto.randomBytes(9).toString('base64url');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(password), user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    return `New password for ${user.name}: ${password}`;
  }
  throw new Error(`Unknown command: ${command}`);
}

run(process.argv.slice(2)).then(console.log, (err) => { console.error(err.message); process.exit(1); });
