# 🛠️ BuildersHub

A place for hackathon builders. Discover people, find teammates, join projects, share builds, and keep projects alive after the hackathon ends — without replacing Discord, GitHub, or Devpost (projects link out to all three).

## Stack

- **Server:** Node.js + Express
- **Database:** SQLite via `better-sqlite3` (a single `data.sqlite` file, created on first run; demo mode also fills it with sample data)
- **Frontend:** No-build vanilla JS single-page app (hash routing), served statically
- **Tests:** Node's built-in test runner (`node:test`) against a real HTTP server + throwaway database
- **Auth:** Email and password (scrypt) with an HttpOnly session cookie. Demo mode adds sample accounts and a switcher.

## Setup & run

```bash
npm install
npm run demo       # http://localhost:3000 with sample people and projects
npm run dev        # same, with auto-restart on file changes
npm start          # real accounts only, starts empty
```

In demo mode the database seeds itself the first time it runs. To reset to fresh demo data:

```bash
npm run seed       # wipes and reseeds data.sqlite
```

Schema changes are migrations in `server/db.js`, so existing data is kept. Set `DATABASE_FILE` to store the database somewhere else.

## Tests

```bash
npm test
```

3 migration tests check that upgrades keep data and that a failed step is undone.

36 API tests cover the main flows end-to-end over HTTP: browsing seeded data, project search and the hackathon filter (including that drafts never show up in either), follows, posts (kinds, links, URL validation, private drafts), comments (create/edit/delete rules), the full project lifecycle (create with GitHub/Devpost/Discord links → add roles → apply → accept/reject → member added + role filled), role edit/delete, leaving and removing members, who can read a pitch, text limits, application withdrawal and duplicate guards, direct invitations (accept/decline), project-following with update fan-out, profile editing with availability, status/visibility/origin changes, messaging with unread counts, notifications, and permission/404 handling.

9 more cover accounts: sign-up, login, sessions, password guessing, blocking, reports and suspending.

## Running it for real

It needs one server with a persistent disk, for example Fly.io, Render or Railway. A `Dockerfile` is included.

```bash
docker build -t buildershub .
docker run -p 3000:3000 -v buildershub-data:/data -e TRUST_PROXY=1 buildershub
```

| Setting | What it does |
|---|---|
| `DATABASE_FILE` | Where the data lives. `/data/buildershub.sqlite` in Docker. |
| `NODE_ENV=production` | Sends the login cookie over HTTPS only. Set in Docker. |
| `TRUST_PROXY=1` | Use behind a host's proxy, so sign-up limits see real addresses. |
| `PORT` | Defaults to 3000. |
| `DEMO=1` | Sample data and one-click logins. Never set it on a real site. |

`GET /health` answers `{"ok":true}`. Back up daily, and copy the file off the server: `npm run backup -- /backups/buildershub.sqlite`.

`api/index.js` and `vercel.json` are for demo previews on Vercel, where the data resets often.

Emails aren't verified, so nobody becomes an admin by signing up. On the server:

```bash
npm run admin -- grant <username>          # can see and act on reports
npm run admin -- new-password <username>   # when someone forgets theirs
npm run admin -- unsuspend <username>
```

## Demo walkthrough

Run `npm run demo` and pick **Ava Chen** from the dropdown in the top right. It switches people — that's how you play both sides of every flow. Notifications, messages, drafts, and permissions all follow the selected user.

1. **Home** — the feed: teammate searches (with external hackathon links), project updates, launches, comments, and Ava's private draft (marked "Draft, only you can see it"). Edit/delete buttons appear on your own posts and comments.
2. **People** — search by name or skill (try "rust"), filter by hackathon or availability (open to hackathons / projects / both / unavailable), follow people, or jump into a DM.
3. **Projects** — search by name, tag or hackathon (try "library"), pick a hackathon, and combine that with its status and where it started (hackathon, side project, coursework, startup). Follow a project (separate from following its owner) to get its update notifications.
4. Open **MergeMate** — as Ava (the owner) you can accept/reject Marco's and Priya's pending applications, add/edit/delete open roles, invite someone directly, change status and public/draft visibility, edit details, delete the project, and post updates.
5. Switch to **Diego Ramírez** — he has a pending invitation to CrowdSense (on Home and Notifications). Accept it to join the team. Switch to **Marco Silva** to withdraw his pending MergeMate application, or reply in his seeded DM thread with Ava.
6. Switch to **Lena Kovács** — her draft project **GraphGarden** is visible only to her in Projects.
7. **Write a post** on Home: a "Looking for teammates" post with a hackathon link (or keep it as a draft). **Add a project** on Projects, with GitHub/Devpost/Discord links, origin, and visibility.
8. **Edit profile** (button on your own profile) — name, headline, bio, skills, GitHub URL, and availability status.

## Project structure

```
server/index.js   app entry; wires static files + API, seeds in demo mode
server/db.js      SQLite schema (users, follows, projects, project_members,
                  project_follows, open_roles, applications, invitations,
                  posts, comments, messages, notifications, sessions,
                  blocks, reports) and its migrations
server/auth.js    sign-up, login, sessions
server/moderation.js  blocking, reports, the admin queue
server/admin.js   npm run admin
server/backup.js  npm run backup
server/seed.js    demo data covering recruiting → applying → accepting →
                  continuing → pausing → completing, plus drafts & invites
server/api.js     REST API + validation + permission checks + notifications
public/           SPA: index.html, styles.css, app.js
api/index.js      demo previews on Vercel
test/             end-to-end API, account and migration tests
```

## Scope notes

Deliberately **not** built (per the brief): chat rooms, code hosting, hackathon registration, judging, payments, AI matching, or external API integrations. Data persists locally in `data.sqlite`; delete it (or `npm run seed`) to start over.
