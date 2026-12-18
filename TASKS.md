# BuildersHub tasks

The product purpose and rules live in `CLAUDE.md`; this file tracks the work.
Mark items `[x]` when done, and move anything decided against to "Not doing".

## Workflow: current vs. intended

### Builder workflow (how people use the app)

| Step | Today | Intended |
|---|---|---|
| Arrive after/around a hackathon | Land on a global feed of the newest 100 posts. | Filter projects and people by your hackathon (the event itself lives on Devpost, linked out). |
| Find teammates | Search people by name/skill and availability; read "looking for teammates" posts; apply to open roles. | Same, plus search projects and roles by tag and hackathon. |
| Form the team | Owner accepts/rejects applications or invites directly. | Same, plus members can leave and owners can remove members. |
| Keep the project alive | Status, updates, project follows; coordination happens on Discord (linked out). | Same. In-app coordination isn't planned. |
| Rediscover past work | Scroll the feed or open a project page; nothing is searchable and old posts fall off the feed. | Search projects and posts by name, tag and hackathon. |
| Show off what you built | Launch posts in the feed. | A Showcase gallery of launched and completed projects. |

### Development workflow

| Area | Today | Intended |
|---|---|---|
| Git | One commit on `main`; uncommitted work sits on `main`. | Feature branches + PRs; commit/push only when asked. |
| Schema changes | Bumping `SCHEMA_VERSION` drops every table. | Ordered, versioned migrations that keep data. |
| Testing | 24 API tests, run by hand. | Every API change adds a test; tests run in CI. |
| Auth | `x-user-id` header + demo user switcher. | Real authentication. |
| Database | Local SQLite file. | Hosted database (likely Postgres). |
| Deployment | Local only. | Hosting, env-based config, CI. |

## Now (decided, next up)

Planned on branch `feature/search-and-showcase`, awaiting go-ahead.

### Search by name, tag and hackathon
- [ ] `GET /api/projects` accepts `q` (name, tagline, description, tags, hackathon name) plus `tag` and `hackathon` filters, combinable with `status`/`origin`.
- [ ] Hackathon filter matches case- and spacing-insensitively. Filter options come from hackathon names already on projects; this is a filter, not a hackathon page.
- [ ] `GET /api/feed` accepts `q` so old updates and launches are findable.
- [ ] Frontend: search bar on Projects; clickable tag chips; the "Born at …" label filters Projects by that hackathon; a hackathon filter on Projects and People.
- [ ] Tests, including that drafts never appear in other users' search results.

### Showcase (launch gallery)
- [ ] `GET /api/showcase`: public projects that are `completed` or have a launch post, newest launch first, with `tag`/`hackathon` filters.
- [ ] "Showcase" nav tab with a card grid (name, tagline, hackathon, tags, team avatars, GitHub/Devpost links).
- [ ] Tests: completed/launched projects appear; drafts and recruiting-only projects don't.

### Shared
- [ ] Seed data: more tags and launches so search and Showcase have content.
- [ ] README: walkthrough, feature list, test count.

## Next

### Missing features
- [ ] **Team membership changes:** members can leave a project; owners can remove members. (No endpoint exists today.)
- [ ] **Feed pagination:** the feed returns only the newest 100 posts, with no way to load more.
- [ ] **Input length limits:** no maximum length on posts, comments, bios, messages, etc.
- [ ] **Owner-featured showcase:** let owners choose to feature a project. Needs a new column, so do it after the migration system exists.

### Production groundwork
- [ ] **Migration system:** replace the drop-and-rebuild block in `server/db.js` with versioned migrations. Prerequisite for any schema change.
- [ ] **Real authentication:** replace the `x-user-id` header and demo user switcher. Today a missing header silently means user 1.
- [ ] **Hosted database:** move off SQLite (likely Postgres).
- [ ] **Deployment:** hosting, env-based config, CI running `npm test`.
- [ ] **Hackathon link:** add an optional Devpost hackathon URL to projects (e.g. `https://hackmit.devpost.com`). It links out to the event on Devpost and, being unique per event, keeps name variants from splitting one hackathon in filters. Store the URL only — no Devpost API calls. Needs migrations.

### Housekeeping
- [x] Commit the pending work (brand assets, lockfile rename, docs) on `feature/search-and-showcase`.
- [ ] Update the README tagline ("for programmers and hackathon builders") to the hackathon-first focus.
- [ ] Fix `package.json` `"main"`: it points to a nonexistent `index.js`; the entry point is `server/index.js`.

## Planned features (approved)

Most of these add tables or columns, so they wait for the **migration system** (Production groundwork). Items marked *(no schema change)* can be built earlier.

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

### Production readiness
- [ ] **Reporting and blocking:** report abusive posts, comments, messages or users; block a user (hides their content, stops their messages). Ship alongside real authentication.
- [ ] **First-run onboarding:** prompt new users for skills, availability and an upcoming hackathon so search and role matching have data. Ship alongside real authentication.

## Later / under consideration
- [ ] **Trending topics:** popular tools, languages and frameworks computed from project tags and user skills. No LLM features.
- [ ] Other ways to encourage creativity (themed build prompts, kudos notes on projects) — revisit after the Showcase and idea board ship.
- [ ] Widen the audience from hackathon builders to programmers in general.

## Not doing
- In-app project coordination (tasks, milestones, boards). Teams coordinate on Discord.
- Hackathon pages or a hackathon directory. Devpost owns events; BuildersHub filters by hackathon and links out to Devpost.
- Anything on the README's "deliberately not built" list: chat rooms, code hosting, hackathon registration, judging, payments, AI matching, external API integrations.
