# BuildersHub tasks

The product purpose and rules live in `CLAUDE.md`; this file tracks the work.
Mark items `[x]` when done, and move anything decided against to "Not doing".

## Workflow: current vs. intended

### Builder workflow (how people use the app)

| Step | Today | Intended |
|---|---|---|
| Arrive after/around a hackathon | Land on a global feed of the newest 100 posts; filter projects and people by hackathon. | Filter projects and people by your hackathon (the event itself lives on Devpost, linked out). |
| Find teammates | Search people by name/skill and availability; search projects; filter both by hackathon; read "looking for teammates" posts; apply to open roles. | Same. |
| Form the team | Owner accepts/rejects applications or invites directly; members can leave and owners can remove members. | Same. |
| Keep the project alive | Status, updates, project follows; coordination happens on Discord (linked out). | Same. In-app coordination isn't planned. |
| Rediscover past work | Search projects by name, description, tag or hackathon. Old posts fall off the feed. | Same. (Feed search: later.) |
| Show off what you built | Launch posts in the feed. | Same for the MVP. (Showcase gallery: later.) |

### Development workflow

| Area | Today | Intended |
|---|---|---|
| Git | `main` holds the initial commit (pushed to `origin`). Work happens on feature branches (`feature/hackathon-filter`, pushed to `origin`); stacked PRs into `main`. | Feature branches + PRs into `main`; commit/push only when asked. |
| Schema changes | Ordered migrations in `server/db.js` that keep data; an unknown version is refused, never wiped. | Same. |
| Testing | 47 tests (API, accounts, migrations), run by hand. | Every API change adds a test; tests run in CI. |
| Auth | Email and password with a session cookie. Demo mode (`DEMO=1`) adds sample accounts and a switcher. Emails are not verified. | Same, plus verified emails and password reset. |
| Database | Local SQLite file. | SQLite on the host for the pilot; hosted database (likely Postgres) later. |
| Deployment | Dockerfile, health check, backups and CI are ready; demo previews on Vercel. Not live. | One server with a persistent disk. |

## Now (decided, next up)

Built on branch `feature/hackathon-filter`.

Trimmed for the lean MVP: only the hackathon filter and basic project search stay. Showcase, tag filters and feed search moved to "For later".

### Hackathon filter and project search
- [x] `GET /api/projects` accepts `q` (name, tagline, description, tags, hackathon name) and a `hackathon` filter, combinable with `status`/`origin`.
- [x] Hackathon filter matches case- and spacing-insensitively. Filter options come from hackathon names already on projects; this is a filter, not a hackathon page.
- [x] Frontend: search bar on Projects; the "Born at …" label filters Projects by that hackathon; a hackathon filter on Projects and People.
- [x] Tests, including that drafts never appear in other users' search results.
- [x] Seed data: enough hackathon names and tags that search and the filter have content.
- [x] README: walkthrough, feature list, test count.

## Next

### Missing features
- [x] **Team membership changes:** members can leave a project; owners can remove members. (No endpoint exists today.)
- [x] **Input length limits:** no maximum length on posts, comments, bios, messages, etc.

### Security gaps (found 2026-12-24)
- [x] Avatars are written into the page without escaping, so a user can run script in other people's browsers.
- [x] `GET /api/projects/:id` sends every application and pitch to anyone, not only the owner and the applicant.
- [x] Draft projects can be followed, and their roles applied to, by anyone who guesses the ID.
- [x] A decided application can be decided again, and accepting one for a filled role still adds a member.

### Production groundwork
- [x] **Migration system:** replace the drop-and-rebuild block in `server/db.js` with versioned migrations. Prerequisite for any schema change.
- [x] **Real authentication:** replace the `x-user-id` header and demo user switcher. Today a missing header silently means user 1.
- [ ] **Email sending:** needed for email verification and a "forgot password" link. Until then the person running the server uses `npm run admin -- new-password <username>`.
- [ ] **Account deletion:** let people delete their account and what they posted.
- [x] **Deployment files:** Dockerfile, health check, backups, and CI running `npm test`.
- [ ] **Go live (user):** pick a host with a persistent disk, deploy, set up a daily off-site backup.
- [x] **Reporting and blocking:** report abusive posts, comments, messages or users; block a user (hides their content, stops their messages). Ship alongside real authentication, since real users and DMs need it.

### Housekeeping
- [x] Commit the pending work (brand assets, lockfile rename, docs) on `feature/hackathon-filter` (then named `feature/search-and-showcase`).
- [x] Update the README tagline ("for programmers and hackathon builders") to the hackathon-first focus.
- [x] Fix `package.json` `"main"`: it pointed to a nonexistent `index.js`; the entry point is `server/index.js`.

## For later (after the pilot)

Kept out of the MVP to keep it lean. The MVP goal is to get the core loop (post a project, list roles, apply/invite, accept, keep it alive) usable by real people at one hackathon. Revisit these once the pilot shows what builders actually need; real usage decides which ones get built. Most add tables or columns, so they also wait for the **migration system**. Items marked *(no schema change)* could be built earlier.

### Finding teammates
- [ ] **"Going to a hackathon" status:** builders post which hackathon they're attending, the role they'll play and the role they're looking for. Filterable by hackathon and role; expires after the event. A structured replacement for free-text teammate posts.
- [ ] **Skills on open roles:** the project owner (team leader) lists required skills on each role. Home shows "roles that match your skills" by plain tag overlap with the user's skills — not AI matching.
- [ ] **Saved searches with alerts:** save a search (e.g. projects tagged `rust` with open roles) and get a notification when something new matches. Builds on the search work and existing notifications.

### Keeping projects alive
- [ ] **Adopt a paused project:** owners of paused or completed projects can mark them "open to a new maintainer"; others can request to take over, and the owner can transfer ownership.
- [ ] **Project milestones:** short dated markers on a project ("Won the education track", "Shipped v1") shown as its history. A record of what happened, not task tracking.

### Trust and creativity
- [ ] **"Worked with" history:** once a project has run its course, teammates confirm they built together; it shows on both profiles. No ratings or like counts.
- [ ] **Builder portfolio:** profile section gathering projects joined, roles held, hackathons attended and launches, in a shareable layout. *(Mostly no schema change; richer once milestones and "worked with" exist.)*
- [ ] **Idea board:** post an idea without a team; others mark "I'd build this"; the author can turn it into a project, inviting the interested people.

### Search extras
- [ ] **Tag filter:** `tag` filter on `GET /api/projects` plus clickable tag chips. (Plain `q` search already matches tags.)
- [ ] **Feed search:** `GET /api/feed` accepts `q` so old updates and launches are findable.
- [ ] **Feed pagination:** the feed returns only the newest 100 posts, with no way to load more. Matters once there's more than one hackathon's worth of posts.

### Showcase
- [ ] **Launch gallery:** `GET /api/showcase` returns public projects that are `completed` or have a launch post, newest launch first, with `tag`/`hackathon` filters. Adds a "Showcase" nav tab with a card grid (name, tagline, hackathon, tags, team avatars, GitHub/Devpost links). Tests: completed and launched projects appear; drafts and recruiting-only projects don't. Seed data needs more launches. *(No schema change.)*
- [ ] **Owner-featured showcase:** let owners choose to feature a project. Needs a new column.

### Infrastructure
- [ ] **Hosted database:** move off SQLite (likely Postgres) once a single SQLite file stops being enough.
- [ ] **Hackathon link:** add an optional Devpost hackathon URL to projects (e.g. `https://hackmit.devpost.com`). It links out to the event on Devpost and, being unique per event, keeps name variants from splitting one hackathon in filters. Store the URL only, with no Devpost API calls. Less pressing while the pilot runs at a single hackathon. Needs migrations.

### Onboarding
- [ ] **First-run onboarding:** prompt new users for skills, availability and an upcoming hackathon so search and role matching have data.

### Under consideration
- [ ] **Trending topics:** popular tools, languages and frameworks computed from project tags and user skills. No LLM features.
- [ ] Other ways to encourage creativity (themed build prompts, kudos notes on projects) — revisit after the Showcase and idea board ship.
- [ ] Widen the audience from hackathon builders to programmers in general.

## Not doing
- In-app project coordination (tasks, planned milestones/deadlines, boards). Teams coordinate on Discord. (The "Project milestones" item under "For later" is different: a record of what already happened, not planning.)
- Hackathon pages or a hackathon directory. Devpost owns events; BuildersHub filters by hackathon and links out to Devpost.
- Anything on the README's "deliberately not built" list: chat rooms, code hosting, hackathon registration, judging, payments, AI matching, external API integrations.
