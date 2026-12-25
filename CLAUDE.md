# BuildersHub

A platform for hackathon builders (for now; possibly programmers in general later) to post about their projects, find teammates and keep projects going after the hackathon. It started as a demo MVP and is **growing toward production**. See README.md for the feature tour and demo walkthrough.

## Product purpose

- **Why it exists:** a focused space for building. Builders shouldn't get lost in the noise of general social media. The platform should encourage creativity and help people make things.
- **Who it's for:** **for now, hackathon participants only.** Design features, copy and seed data around hackathon use cases. Later the platform may widen to programmers in general, so avoid choices that would make that hard (for example, don't assume every project or user is tied to a hackathon in the schema). Don't build general-programmer features yet. The existing non-hackathon options (project origins `side_project`/`coursework`/`startup`, availability "open to projects") stay in place; don't remove or hide them.
- **What guides features:** there is no fixed feature list. A feature belongs if it helps builders reach a real goal, such as finding teammates, keeping a project alive after the hackathon or rediscovering past project information. Features that only drive engagement for its own sake don't belong.
- **Roadmap:** planned work, priorities and known gaps are tracked in `TASKS.md`.
- **Not planned:** in-app project coordination (tasks, milestones, boards). Teams coordinate on Discord; BuildersHub keeps project status and updates and links out.
- **Scope limits still apply.** Discord, GitHub and Devpost stay linked out to, not rebuilt. That includes hackathon pages: Devpost owns hackathon events, so BuildersHub only filters by hackathon and links out. The README's "deliberately not built" list (chat rooms, code hosting, hackathon registration, judging, payments, AI matching, external API integrations) still holds. Don't propose those features unless the user brings them up. The one exception is **real auth**, which is planned (see `TASKS.md`).

## Commands

```bash
npm start        # http://localhost:3000, real accounts only, no sample data
npm run demo     # with sample people and the account switcher
npm run dev      # demo mode, auto-restarts on file changes
npm test         # node:test end-to-end tests (test/)
npm run seed     # wipes data.sqlite and reseeds demo data
npm run admin    # grant or revoke admin, unsuspend, set a new password
```

## Architecture

- `server/index.js`: `createApp(dbFile)` builds the Express app, seeds an empty DB, serves `/api` and the static SPA (all non-`/api` routes fall back to `index.html`).
- `server/db.js`: `better-sqlite3` schema (WAL, foreign keys on) and the migrations. The version is stored in `PRAGMA user_version`; the file comes from `DATABASE_FILE`.
- `server/api.js`: the whole REST API in one `createApi(db)` router. It holds validation (enum lists at the top, `validUrl`/`badUrls`), permission checks, and notifications (`notify()`, which skips self-notifications).
- `server/auth.js`: sign-up, login and sessions. `loadUser` sets `req.userId` (0 for visitors); read it through `me(req)`. A new route needs a login unless it is added to `PUBLIC_PAGES` in `api.js`.
- `server/moderation.js`: blocking, reports and the admin queue. Any query that lists people or what they wrote must use `visibleAuthor()`; any lookup of another user, `findUser()`.
- `server/seed.js`: demo users, projects, posts, applications, invites and DMs.
- `public/`: vanilla JS single-page app with hash routing (`route()` in `app.js`) and no build step. All API calls go through the `api()` helper, which sends people to log in on a 401.
- `test/api.test.js`: starts a real HTTP server on a throwaway `test/test.sqlite` and exercises flows over `fetch`.

## Demo shortcuts: don't dig them in deeper

These are deliberate MVP shortcuts that `TASKS.md` plans to replace. Flag it when a change touches them:

- **Database:** SQLite. Prefer plain, portable SQL and avoid SQLite-only features where a portable form exists.
- **Config:** read config from environment variables (as `PORT` is), never hard-code it.
- The frontend has no framework and no build step today. That isn't a hard rule: suggest a framework or build step if a change clearly calls for it, but ask before introducing one.

## Rules

### Database schema changes: write real migrations
- Data must survive schema changes. Add a step to `MIGRATIONS` in `server/db.js`; each runs once, in a transaction, keyed by `user_version`.
- Never edit a step that has shipped, or `BASE_SCHEMA`.
- Update `seed.js` so fresh databases still get sensible demo data.

### Testing
- Every API change adds or updates a test in `test/api.test.js` (use the `req(method, url, { user, body })` helper).
- Run `npm test` and make sure it passes before calling work done. If it fails, say so and show the failure.

### Security
- SQL must use parameterized `db.prepare(...)` with `?` placeholders. Never interpolate request data into SQL.
- In the SPA, every user-provided value rendered into HTML goes through `esc()`.
- Validate user-supplied URLs server-side with `validUrl`/`badUrls` (http/https only).
- Permission checks (owner/author/member) live in `api.js` on the server. Client-side hiding of buttons is cosmetic only. Return `403` when an action isn't allowed and `404` for missing resources *and* for drafts the caller may not see.
- API errors are JSON: `{ error: "Human-readable message" }`.

### Docs
- Keep README.md in sync when features change: the test count and coverage summary, the demo walkthrough, the project structure and the scope notes.
- Seed/demo data may change freely; just update the README walkthrough to match.

## Workflow
- **Git:** never commit to `main`. Work on a feature branch, and commit, push or open a PR only when asked.
- **Tasks:** check `TASKS.md` before starting feature work. When a task is finished, tick it off; when new work or a gap is found, add it there rather than to this file.
- **Workflow tables:** after a major change (a shipped feature, or a change to the schema, auth, testing, database or deployment), update the "Workflow: current vs. intended" tables in `TASKS.md`. Move what now exists into the "Today" column and revise the "Intended" column if the goal has changed.
- **Planning:** for multi-file features or anything touching the schema, auth or architecture, propose a short plan and wait for approval first. Small fixes can be made directly.
