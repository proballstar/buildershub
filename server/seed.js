// Seeds the database with realistic demo data. Safe to re-run: wipes and reloads.
//
// The seed intentionally covers every project-lifecycle scenario:
//   recruiting  -> MergeMate (open roles, pending applications, pending invite)
//   applying    -> Marco & Priya have pending applications on MergeMate
//   accepting   -> Sam's CrowdSense application was accepted (he is on the team)
//   continuing  -> CrowdSense is active post-hackathon and posting updates
//   pausing     -> PocketPantry is paused with a note about resuming
//   completing  -> LatencyLens shipped v1.0 and is marked completed
// Plus: a draft post and a draft project, project follows, comments,
// a rejected application, and varied availability statuses.
function seed(db) {
  db.exec(`
    DELETE FROM reports; DELETE FROM blocks; DELETE FROM sessions; DELETE FROM notifications; DELETE FROM messages; DELETE FROM comments; DELETE FROM posts;
    DELETE FROM invitations; DELETE FROM applications; DELETE FROM open_roles;
    DELETE FROM project_follows; DELETE FROM project_members;
    DELETE FROM projects; DELETE FROM follows; DELETE FROM users;
    DELETE FROM sqlite_sequence;
  `);

  const insUser = db.prepare(`INSERT INTO users (handle,name,avatar,headline,bio,skills,location,github_url,availability)
    VALUES (@handle,@name,@avatar,@headline,@bio,@skills,@location,@github_url,@availability)`);

  const users = [
    { handle: 'ava', name: 'Ava Chen', avatar: '🦊', headline: 'Full-stack dev · 6x hackathon finalist', bio: 'I ship fast and love turning weekend hacks into real products. Previously built tooling at a fintech startup.', skills: 'TypeScript,React,Node,Postgres', location: 'San Francisco, CA', github_url: 'https://github.com/avachen', availability: 'both' },
    { handle: 'marco', name: 'Marco Silva', avatar: '🐙', headline: 'Backend & infra · Go, Rust, k8s', bio: 'Distributed systems nerd. I keep the demo alive when everyone else is asleep at 4am.', skills: 'Go,Rust,Kubernetes,gRPC', location: 'Lisbon, PT', github_url: 'https://github.com/marcosilva', availability: 'projects' },
    { handle: 'priya', name: 'Priya Nair', avatar: '🦉', headline: 'ML engineer · LLM apps & evals', bio: 'I build ML features that actually ship. Always looking for designers to pair with.', skills: 'Python,PyTorch,LangChain,SQL', location: 'Bangalore, IN', github_url: 'https://github.com/priyanair', availability: 'both' },
    { handle: 'jules', name: 'Jules Moreau', avatar: '🐸', headline: 'Product designer who codes', bio: 'Figma by day, CSS by night. I care about the last 10% that makes a demo feel real.', skills: 'Figma,Design Systems,CSS,Svelte', location: 'Montréal, CA', github_url: 'https://github.com/julesmoreau', availability: 'hackathons' },
    { handle: 'sam', name: 'Sam Okafor', avatar: '🦁', headline: 'Mobile dev · React Native & Swift', bio: 'Shipped 3 apps to the App Store before graduating. Hackathons are my cardio.', skills: 'React Native,Swift,Firebase,Expo', location: 'London, UK', github_url: 'https://github.com/samokafor', availability: 'hackathons' },
    { handle: 'lena', name: 'Lena Kovács', avatar: '🐝', headline: 'Data viz & frontend · D3, WebGL', bio: 'I make dashboards people actually want to look at. Ex-newsroom graphics.', skills: 'D3,WebGL,React,Python', location: 'Berlin, DE', github_url: 'https://github.com/lenakovacs', availability: 'projects' },
    { handle: 'diego', name: 'Diego Ramírez', avatar: '🐢', headline: 'Security & CTF player', bio: 'Blue team by profession, CTF red team on weekends. Happy to harden your hack.', skills: 'Security,Python,Linux,Networking', location: 'Mexico City, MX', github_url: 'https://github.com/diegoramirez', availability: 'unavailable' },
  ];
  for (const u of users) insUser.run(u);

  const insFollow = db.prepare('INSERT INTO follows (follower_id, followee_id) VALUES (?,?)');
  const followPairs = [[1,2],[1,3],[1,4],[2,1],[3,1],[3,4],[4,1],[4,3],[5,1],[5,2],[6,3],[7,2],[2,6],[6,1]];
  for (const [a,b] of followPairs) insFollow.run(a,b);

  const insProject = db.prepare(`INSERT INTO projects (owner_id,name,tagline,description,status,origin,visibility,tags,github_url,devpost_url,discord_url,hackathon_name)
    VALUES (@owner_id,@name,@tagline,@description,@status,@origin,@visibility,@tags,@github_url,@devpost_url,@discord_url,@hackathon_name)`);

  const projects = [
    { owner_id: 1, name: 'MergeMate', tagline: 'AI code-review buddy for student teams', description: 'Started at HackMIT — MergeMate leaves friendly, educational review comments on PRs so student teams learn best practices while shipping. We won the education track and are continuing it as an open-source project.\n\nCurrent focus: GitHub App rewrite and better inline suggestions.', status: 'recruiting', origin: 'hackathon', visibility: 'public', tags: 'ai,devtools,education', github_url: 'https://github.com/avachen/mergemate', devpost_url: 'https://devpost.com/software/mergemate', discord_url: 'https://discord.gg/mergemate', hackathon_name: 'HackMIT 2025' },
    { owner_id: 3, name: 'CrowdSense', tagline: 'Real-time crowd density maps for campus events', description: 'CrowdSense fuses WiFi telemetry with volunteer check-ins to show live heatmaps of busy spots on campus. Built at TreeHacks; the dining-hall demo got a standing ovation.\n\nNext up: privacy-preserving aggregation and a public API.', status: 'active', origin: 'hackathon', visibility: 'public', tags: 'maps,iot,data', github_url: 'https://github.com/priyanair/crowdsense', devpost_url: 'https://devpost.com/software/crowdsense', discord_url: 'https://discord.gg/crowdsense', hackathon_name: 'TreeHacks 2026' },
    { owner_id: 2, name: 'LatencyLens', tagline: 'One-command distributed tracing for hackathon demos', description: 'Drop-in sidecar that traces your microservices demo and renders a flame graph in the browser. No config, no vendor lock-in. Built in 36 hours at ETHGlobal, now a proper OSS tool.', status: 'completed', origin: 'hackathon', visibility: 'public', tags: 'devtools,observability,go', github_url: 'https://github.com/marcosilva/latencylens', devpost_url: 'https://devpost.com/software/latencylens', discord_url: '', hackathon_name: 'ETHGlobal Lisbon 2025' },
    { owner_id: 5, name: 'PocketPantry', tagline: 'Scan groceries, get recipes, waste less food', description: 'Mobile app that tracks what is in your fridge via receipt scanning and suggests recipes before things expire. Paused while Sam finishes exams — looking to resume in August.', status: 'paused', origin: 'side_project', visibility: 'public', tags: 'mobile,sustainability,ml', github_url: 'https://github.com/samokafor/pocketpantry', devpost_url: '', discord_url: 'https://discord.gg/pocketpantry', hackathon_name: 'Hack the North 2025' },
    { owner_id: 6, name: 'GraphGarden', tagline: 'A generative data-viz playground (draft)', description: 'Early sketch: compose D3 charts like Lego bricks and export embeddable widgets. Not ready to show yet — collecting ideas.', status: 'active', origin: 'side_project', visibility: 'draft', tags: 'dataviz,webgl', github_url: '', devpost_url: '', discord_url: '', hackathon_name: '' },
    { owner_id: 4, name: 'SignSpot', tagline: 'Finds an ASL interpreter for a campus event', description: 'Event organizers post a time and place, and student interpreters pick up the shifts they can cover. Built at HackMIT with two interpreters on the team.\n\nWe are adding calendar sync before the spring term.', status: 'recruiting', origin: 'hackathon', visibility: 'public', tags: 'accessibility,education,web', github_url: 'https://github.com/julesmoreau/signspot', devpost_url: 'https://devpost.com/software/signspot', discord_url: '', hackathon_name: 'HackMIT 2025' },
    { owner_id: 2, name: 'QuietHours', tagline: 'Shows which library floors are actually quiet', description: 'Cheap sound sensors on each floor and a page that loads fast on library wifi. Built at TreeHacks and still running on three floors.', status: 'active', origin: 'hackathon', visibility: 'public', tags: 'iot,go,hardware', github_url: 'https://github.com/marcosilva/quiethours', devpost_url: 'https://devpost.com/software/quiethours', discord_url: '', hackathon_name: 'TreeHacks 2026' },
  ];
  for (const p of projects) insProject.run(p);

  const insMember = db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?,?,?)');
  insMember.run(1, 1, 'Founder'); insMember.run(1, 4, 'Design');
  insMember.run(2, 3, 'Founder'); insMember.run(2, 6, 'Data viz'); insMember.run(2, 2, 'Backend'); insMember.run(2, 5, 'Mobile developer');
  insMember.run(3, 2, 'Founder'); insMember.run(3, 1, 'Frontend');
  insMember.run(4, 5, 'Founder');
  insMember.run(5, 6, 'Founder');
  insMember.run(6, 4, 'Founder'); insMember.run(6, 5, 'Mobile');
  insMember.run(7, 2, 'Founder');

  const insPFollow = db.prepare('INSERT INTO project_follows (user_id, project_id) VALUES (?,?)');
  const pFollows = [[2,1],[3,1],[5,1],[6,1],[1,2],[4,2],[7,2],[1,3],[3,3],[6,4]];
  for (const [u,p] of pFollows) insPFollow.run(u,p);

  const insRole = db.prepare('INSERT INTO open_roles (project_id, title, description, filled) VALUES (?,?,?,?)');
  insRole.run(1, 'Backend engineer (Node/TS)', 'Own the GitHub App rewrite: webhooks, queueing, and the comment engine. ~5 hrs/week.', 0);
  insRole.run(1, 'Prompt engineer', 'Improve review-comment quality and build a small eval harness.', 0);
  insRole.run(2, 'Mobile developer', 'Build the volunteer check-in app in React Native or Flutter.', 1);
  insRole.run(4, 'ML engineer', 'Improve receipt OCR accuracy; currently ~78% on crumpled receipts.', 0);
  insRole.run(6, 'Backend engineer', 'Add calendar sync and shift reminders. Python or Node, about 4 hrs/week.', 0);

  const insApp = db.prepare('INSERT INTO applications (role_id, applicant_id, pitch, status) VALUES (?,?,?,?)');
  insApp.run(1, 2, 'I write Go daily but Node is my hackathon language. Happy to own webhooks + queueing — did exactly this for LatencyLens.', 'pending');
  insApp.run(2, 3, 'I build LLM evals for a living. Can bring a small golden set + CI harness in a weekend.', 'pending');
  insApp.run(3, 5, 'React Native is my main stack — shipped 3 apps. Would love to build the check-in flow.', 'accepted');
  insApp.run(3, 7, 'I could moonlight on this between CTFs.', 'rejected');
  insApp.run(4, 3, 'Receipt OCR is a fun constrained problem. I have a fine-tuning pipeline we can reuse.', 'pending');

  const insInvite = db.prepare('INSERT INTO invitations (project_id, inviter_id, invitee_id, role_title, message, status) VALUES (?,?,?,?,?,?)');
  insInvite.run(2, 3, 7, 'Security reviewer', 'Diego, we handle location data — would love a privacy/security pass before the public API ships.', 'pending');
  insInvite.run(1, 1, 4, 'Design', 'Jules, want to make MergeMate beautiful?', 'accepted');

  const insPost = db.prepare(`INSERT INTO posts (author_id, project_id, kind, visibility, body, link_url, link_label, created_at)
    VALUES (?,?,?,?,?,?,?, datetime('now', ?))`);

  insPost.run(1, null, 'teammates', 'public', 'Looking for 2 teammates for HackGT next month! I want to build a tool that turns lecture recordings into flashcards. Need: one ML person, one designer. I bring full-stack + a track record of actually finishing 😄', 'https://hack.gt', 'HackGT — Oct 17–19', '-2 hours');
  insPost.run(3, 2, 'update', 'public', 'CrowdSense update: privacy-preserving aggregation is live! We now add calibrated noise before anything leaves the edge node. Big thanks to @lena for the new heatmap renderer — 60fps on a phone.', '', '', '-6 hours');
  insPost.run(2, 3, 'launch', 'public', 'LatencyLens v1.0 is out 🎉 What started as a 36-hour ETHGlobal hack is now on GitHub with 400 stars. Huge thanks to @ava for the frontend. Marking the project completed — go trace your demos!', 'https://github.com/marcosilva/latencylens', 'GitHub — latencylens', '-1 day');
  insPost.run(4, null, 'post', 'public', 'Hot take from judging a college hackathon this weekend: the teams that won were not the ones with the fanciest models — they were the ones whose demo told a story in under 90 seconds. Practice the demo, not just the code.', '', '', '-1 day');
  insPost.run(5, null, 'teammates', 'public', 'Anyone doing Hack the North this year? PocketPantry is paused but I want to hack something new — thinking accessibility tooling. Need a backend person and someone who knows WCAG deeply.', 'https://hackthenorth.com', 'Hack the North', '-2 days');
  insPost.run(6, 2, 'update', 'public', 'New CrowdSense heatmap renderer: moved from SVG to WebGL instancing. 12k points at 60fps on a mid-range phone. Write-up coming.', '', '', '-2 days');
  insPost.run(7, null, 'post', 'public', 'PSA for hackathon teams: your .env file is in your public repo. Yes, yours. I found 14 live API keys in winning-project repos this month. Rotate your keys and add .env to .gitignore before you push.', '', '', '-3 days');
  insPost.run(1, 1, 'update', 'public', 'MergeMate is officially continuing post-hackathon! We are rewriting it as a GitHub App and opening two roles — backend and prompt engineering. Recruiting is open, come build with us.', '', '', '-3 days');
  insPost.run(1, null, 'post', 'draft', 'DRAFT: retrospective on 6 hackathons — what I would tell my past self. (Still polishing, not published yet.)', '', '', '-4 hours');

  const insComment = db.prepare(`INSERT INTO comments (post_id, author_id, body, created_at) VALUES (?,?,?, datetime('now', ?))`);
  insComment.run(1, 3, 'Flashcards from lectures is such a real need — my whole lab would use this. What ML stack are you thinking?', '-90 minutes');
  insComment.run(1, 4, 'If you still need a designer after HackGT sign-ups close, ping me!', '-1 hour');
  insComment.run(3, 1, 'Building the frontend for this was the most fun I had all year. Congrats on v1 🎉', '-20 hours');
  insComment.run(7, 2, 'Guilty. Rotating keys as we speak 🫠', '-2 days');

  const insMsg = db.prepare(`INSERT INTO messages (sender_id, recipient_id, body, read, created_at) VALUES (?,?,?,?, datetime('now', ?))`);
  insMsg.run(2, 1, 'Hey Ava! Saw MergeMate is recruiting — I applied for the backend role. Happy to chat about the webhook design whenever.', 1, '-5 hours');
  insMsg.run(1, 2, 'Marco! Yes, saw your application — your LatencyLens work is exactly the experience we need. Free for a call Thursday?', 1, '-4 hours');
  insMsg.run(2, 1, 'Thursday works. I will sketch a queueing proposal before then.', 0, '-3 hours');
  insMsg.run(4, 1, 'The new MergeMate landing page mock is in Figma — tore up my old idea, this one is much cleaner. Look when you can!', 0, '-1 day');
  insMsg.run(3, 6, 'Lena, the WebGL renderer is unreal. Want to co-present CrowdSense at the campus demo night?', 1, '-1 day');
  insMsg.run(6, 3, 'Absolutely in. I will prep the live demo dataset.', 1, '-1 day');

  const insNotif = db.prepare(`INSERT INTO notifications (user_id, actor_id, type, text, href, read, created_at) VALUES (?,?,?,?,?,?, datetime('now', ?))`);
  insNotif.run(1, 2, 'application', 'Marco Silva applied to Backend engineer (Node/TS) on MergeMate', '#/projects/1', 0, '-5 hours');
  insNotif.run(1, 3, 'application', 'Priya Nair applied to Prompt engineer on MergeMate', '#/projects/1', 0, '-4 hours');
  insNotif.run(1, 3, 'comment', 'Priya Nair commented on your post', '#/feed', 0, '-90 minutes');
  insNotif.run(1, 5, 'follow', 'Sam Okafor started following you', '#/users/5', 0, '-1 day');
  insNotif.run(1, 4, 'message', 'New message from Jules Moreau', '#/messages/4', 1, '-1 day');
  insNotif.run(7, 3, 'invitation', 'Priya Nair invited you to join CrowdSense as Security reviewer', '#/notifications', 0, '-8 hours');
  insNotif.run(3, 5, 'application', 'Sam Okafor applied to Mobile developer on CrowdSense', '#/projects/2', 1, '-2 days');
  insNotif.run(5, 3, 'application_decision', 'Your application to Mobile developer on CrowdSense was accepted 🎉', '#/projects/2', 0, '-2 days');
  insNotif.run(7, 3, 'application_decision', 'Your application to Mobile developer on CrowdSense was rejected', '#/projects/2', 1, '-2 days');
}

module.exports = { seed };
