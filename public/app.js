/* BuildersHub SPA: hash-routed, no build step. */
const $app = document.getElementById('app');
const $toast = document.getElementById('toast');

// ---------- who is logged in ----------
let ACCOUNT = null; // null for visitors
let ME = 0;
let DEMO = false;
function setAccount({ user, demo }) {
  ACCOUNT = user;
  ME = user ? user.id : 0;
  DEMO = demo;
}

// ---------- helpers ----------
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (res.status === 401 && !path.startsWith('/auth/')) {
    // Remember the page, so logging in returns to it.
    if (!/^#\/(login|signup)/.test(location.hash)) sessionStorage.setItem('bh_next', location.hash);
    if (ME) setAccount({ user: null, demo: DEMO });
    renderAccount();
    location.hash = '#/login';
  }
  if (!res.ok) throw Object.assign(new Error((data && data.error) || 'That did not go through. Try again in a moment.'), { status: res.status });
  return data;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function timeAgo(iso) {
  const d = new Date(iso.replace(' ', 'T') + 'Z');
  const s = Math.max(1, (Date.now() - d.getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return d.toLocaleDateString();
}

let toastTimer;
function toast(msg, isError = false) {
  $toast.textContent = msg;
  $toast.className = 'toast' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $toast.classList.add('hidden'), 2600);
}

function loadingView() { return `<div class="loading"><div class="spinner"></div>Loading…</div>`; }
function errorView(err) {
  if (err.status === 404) return `<h1>${esc(err.message)}</h1><p class="gap-top">It may have been deleted, or the link is wrong. <a href="#/projects">See all projects</a></p>`;
  return `<div class="error-box"><b>Something went wrong.</b> ${esc(err.message)}
    <div class="gap-top"><button class="btn btn-sm" onclick="route()">Try again</button></div></div>`;
}
function emptyView(title, hint) {
  return `<div class="empty"><b>${esc(title)}</b>${hint ? `<div>${hint}</div>` : ''}</div>`;
}

// Confirm something, or ask for text, then run it. Stays open if that fails, so nothing typed is lost.
// Resolves to false if cancelled.
function ask({ title, text = '', fields = [], ok, danger = false, run = () => {} }) {
  const d = document.createElement('dialog');
  d.setAttribute('aria-labelledby', 'ask-title');
  d.innerHTML = `<form method="dialog"><h2 id="ask-title">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}
    ${fields.map(f => `<label for="ask-${f.name}">${esc(f.label)}</label>
      ${f.long ? `<textarea id="ask-${f.name}" name="${f.name}" maxlength="${f.max}" ${f.required ? 'required' : ''}>${esc(f.value)}</textarea>`
        : `<input type="text" id="ask-${f.name}" name="${f.name}" maxlength="${f.max}" value="${esc(f.value)}" ${f.required ? 'required' : ''}>`}`).join('')}
    <div class="form-error" role="alert"></div>
    <div class="row end"><button type="button" class="btn" data-no>Cancel</button>
      <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(ok)}</button></div></form>`;
  document.body.append(d);
  d.showModal();
  return new Promise((resolve) => {
    let done = false;
    d.querySelector('[data-no]').onclick = () => d.close();
    d.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const button = d.querySelector('button:not([data-no])');
      button.disabled = true;
      try {
        await run(Object.fromEntries(new FormData(e.target)));
        done = true;
        d.close();
      } catch (err) {
        d.querySelector('.form-error').textContent = err.message;
        button.disabled = false;
      }
    };
    d.onclose = () => { d.remove(); resolve(done); };
  });
}

function chips(csv) { return (csv || '').split(',').filter(Boolean).map(t => `<span class="chip">${esc(t.trim())}</span>`).join(''); }
const PROJECT_STATUS = { recruiting: 'Looking for teammates', active: 'In progress', paused: 'Paused', completed: 'Finished' };
const STATUS_LABEL = { ...PROJECT_STATUS, pending: 'Waiting for an answer', accepted: 'Accepted', rejected: 'Declined' };
function statusPill(s) { return `<span class="pill ${s}">${STATUS_LABEL[s] || esc(s)}</span>`; }
const DRAFT_PILL = '<span class="pill paused">Draft, only you can see it</span>';
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const options = (labels, selected) => Object.entries(labels).map(([v, l]) =>
  `<option value="${v}" ${v === selected ? 'selected' : ''}>${l}</option>`).join('');

function face(person, size = '') {
  const letters = person.name.trim().split(/\s+/).map(w => [...w][0]);
  const initials = letters.length > 1 ? letters[0] + letters.at(-1) : letters[0];
  return `<span class="avatar ${size}" aria-hidden="true">${esc(initials.toUpperCase())}</span>`;
}

const AVAIL_LABEL = {
  both: 'Open to hackathons and projects',
  hackathons: 'Open to hackathons',
  projects: 'Open to projects',
  unavailable: 'Not available right now',
};
const ORIGIN_LABEL = { hackathon: 'Hackathon', side_project: 'Side project', coursework: 'Coursework', startup: 'Startup' };

const KIND_LABEL = { teammates: 'Looking for teammates', update: 'Project update', launch: 'Launch' };

function personRow(u, sub) {
  return `<div class="person-row">
    ${face(u)}
    <div class="who">
      <div class="name"><a href="#/users/${u.id}">${esc(u.name)}</a> <span class="muted small">@${esc(u.handle)}</span></div>
      <div class="muted small">${esc(sub ?? u.headline ?? '')}</div>
    </div></div>`;
}

const reportButton = (type, id, name) =>
  `<button class="text-btn" data-report="${type}" data-id="${id}" aria-label="Report ${type === 'user' ? '' : `${type} by `}${esc(name)}">Report</button>`;
const followButton = (u, cls = '') =>
  `<button class="btn ${cls}" data-follow="${u.id}" aria-pressed="${!!u.is_following}">${u.is_following ? 'Following' : 'Follow'}</button>`;

function commentBlock(p) {
  const items = p.comments.map(c => `<div class="comment" id="comment-${c.id}">
      ${face(c.author, 'sm')}
      <div class="comment-body">
        <a class="name small" href="#/users/${c.author.id}">${esc(c.author.name)}</a> <span class="muted small">${timeAgo(c.created_at)}</span>
        <div class="small" data-cbody="${c.id}">${esc(c.body)}</div>
        ${c.is_mine ? `<span class="row-actions">
        <button class="text-btn" data-editcomment="${c.id}">Edit</button>
        <button class="text-btn" data-delcomment="${c.id}" aria-label="Delete comment by ${esc(c.author.name)}">Delete</button></span>`
      : ME ? `<span class="row-actions">${p.is_mine ? `<button class="text-btn" data-delcomment="${c.id}" aria-label="Delete comment by ${esc(c.author.name)}">Delete</button>` : ''}
        ${reportButton('comment', c.id, c.author.name)}</span>` : ''}
      </div>
    </div>`).join('');
  return `<div class="comments">
    ${items}
    ${ME ? `<form class="comment-form" data-commentpost="${p.id}">
      <input type="text" placeholder="Write a comment" aria-label="Add a comment" autocomplete="off">
      <button class="btn">Comment</button>
    </form>` : ''}
  </div>`;
}

function postCard(p) {
  const mineActions = p.is_mine ? `<span class="row-actions">
      ${p.visibility === 'draft' ? `<button class="btn btn-sm btn-primary" data-publish="${p.id}">Publish</button>` : ''}
      <button class="text-btn" data-editpost="${p.id}">Edit</button>
      <button class="text-btn" data-delpost="${p.id}">Delete</button>
    </span>` : ME ? `<span class="row-actions">${reportButton('post', p.id, p.author.name)}</span>` : '';
  return `<article class="post" id="post-${p.id}">
    <div class="post-head">
      ${personRow(p.author, [KIND_LABEL[p.kind], timeAgo(p.created_at)].filter(Boolean).join(' · '))}
      ${p.visibility === 'draft' ? DRAFT_PILL : ''}
      ${mineActions}
    </div>
    <div class="body" data-pbody="${p.id}">${esc(p.body)}</div>
    ${p.link_url ? `<a class="link-card" href="${esc(p.link_url)}" target="_blank" rel="noopener">${esc(p.link_label || p.link_url)}</a>` : ''}
    ${p.project ? `<div class="project-ref">Project: <a href="#/projects/${p.project.id}">${esc(p.project.name)}</a></div>` : ''}
    ${p.visibility === 'draft' ? '' : commentBlock(p)}
  </article>`;
}

function projectCard(p) {
  return `<article class="card">
    <h3><a href="#/projects/${p.id}">${esc(p.name)}</a></h3>
    <p>${esc(p.tagline)}</p>
    <div class="row">${p.visibility === 'draft' ? DRAFT_PILL : ''}${statusPill(p.status)}
      ${p.open_roles.length ? `<b class="small">${count(p.open_roles.length, 'open role')}</b>` : ''}</div>
    <div class="muted small foot">${[esc(p.hackathon_name) || ORIGIN_LABEL[p.origin], count(p.members.length, 'person', 'people'), count(p.follower_count, 'follower')].filter(Boolean).join(' · ')}</div>
  </article>`;
}

// Swap a rendered body <div> for an inline edit box.
function inlineEdit(container, initial, onSave) {
  const box = document.createElement('div');
  box.innerHTML = `<textarea class="short" aria-label="Edit text">${esc(initial)}</textarea>
    <div class="row gap-top">
      <button class="btn btn-primary" data-save>Save</button>
      <button class="btn" data-cancel>Cancel</button></div>`;
  const orig = container.innerHTML;
  container.innerHTML = '';
  container.appendChild(box);
  const ta = box.querySelector('textarea');
  ta.focus();
  box.querySelector('[data-cancel]').onclick = () => { container.innerHTML = orig; };
  box.querySelector('[data-save]').onclick = async () => {
    try { await onSave(ta.value); } catch (err) { toast(err.message, true); }
  };
}

// ---------- pages ----------
const pages = {};

pages.feed = async () => {
  const [posts, invites] = await Promise.all([api('/feed'), ME ? api('/invitations') : []]);
  const welcome = ME ? '' : `<div class="welcome">
      <h1>Find teammates for your next hackathon</h1>
      <p>Post your project, list the roles you need, and keep building together after the weekend.</p>
      <div class="row"><a class="btn btn-primary" href="#/signup">Sign up</a> <a class="btn" href="#/projects">See projects</a></div></div>`;
  return `<div class="column">${ME ? '<div class="page-title"><h1>Home</h1><a class="btn btn-primary" href="#/create">Write a post</a></div>' : welcome}
    ${inviteCard(invites)}${ME ? '' : '<h2 class="section-h">Latest posts</h2>'}
    ${posts.length ? posts.map(postCard).join('') : emptyView('No posts yet', 'Share what you are building, or say who you are looking for.')}</div>`;
};

function inviteCard(invites) {
  return invites.length ? `<div class="card"><h2>${count(invites.length, 'project invitation')}</h2>${invites.map(inviteRow).join('')}</div>` : '';
}

function inviteRow(i) {
  return `<div class="role">
    <b>${esc(i.inviter.name)}</b> invited you to join <a href="#/projects/${i.project.id}"><b>${esc(i.project.name)}</b></a> as <b>${esc(i.role_title)}</b>
    ${i.message ? `<div class="muted small">“${esc(i.message)}”</div>` : ''}
    <div class="row gap-top">
      <button class="btn btn-sm btn-primary" data-invite="${i.id}" data-status="accepted">Accept</button>
      <button class="btn btn-sm" data-invite="${i.id}" data-status="declined">Decline</button>
    </div></div>`;
}

// Reads and writes the filters kept in the address, so they combine and survive Back.
const hashParams = () => new URLSearchParams(location.hash.split('?')[1] || '');
function hashWith(key, value) {
  const params = hashParams();
  value ? params.set(key, value) : params.delete(key);
  return location.hash.split('?')[0] + (params.toString() ? '?' + params : '');
}

function hackathonSelect(hackathons, selected) {
  const key = (s) => s.toLowerCase().replace(/\s+/g, '');
  return `<select data-filter="hackathon" aria-label="Hackathon">
    <option value="">Any hackathon</option>
    ${hackathons.map(h => `<option value="${esc(h.name)}" ${key(h.name) === key(selected) ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}
  </select>`;
}

pages.people = async (query) => {
  const [q, avail, hackathon] = ['q', 'availability', 'hackathon'].map(k => query.get(k) || '');
  const [users, hackathons] = await Promise.all([api('/users?' + query), api('/hackathons')]);
  const cards = users.filter(u => !u.is_me).map(u => `<article class="card">
      ${personRow(u)}
      <div>${chips(u.skills)}</div>
      <div class="muted small">${[AVAIL_LABEL[u.availability], esc(u.location)].filter(Boolean).join(' · ')}</div>
      <div class="row foot">
        <a class="btn btn-sm" href="#/messages/${u.id}">Message</a>
        ${followButton(u, 'btn-sm')}
      </div>
    </article>`).join('');
  const availability = { '': 'Any availability', hackathons: 'Open to hackathons', projects: 'Open to projects', both: 'Open to hackathons and projects', unavailable: 'Not available' };
  return `<div class="page-title"><h1>People</h1></div>
    <div class="searchbar"><input type="search" data-search="people" aria-label="Search people" placeholder="Name, skill or headline" value="${esc(q)}">
      <select data-filter="availability" aria-label="Availability">${options(availability, avail)}</select>${hackathonSelect(hackathons, hackathon)}</div>
    ${cards ? `<div class="grid">${cards}</div>` : emptyView('No people match', 'Try a different search, or clear a filter.')}`;
};

pages.projects = async (query) => {
  const [q, status, origin, hackathon] = ['q', 'status', 'origin', 'hackathon'].map(k => query.get(k) || '');
  const [projects, hackathons] = await Promise.all([api('/projects?' + query), api('/hackathons')]);
  return `<div class="page-title"><h1>Projects</h1><a class="btn btn-primary" href="#/create?tab=project">Add a project</a></div>
    <div class="searchbar"><input type="search" data-search="projects" aria-label="Search projects" placeholder="Name, tag or hackathon" value="${esc(q)}">
      <select data-filter="status" aria-label="Status">${options({ '': 'Any status', ...PROJECT_STATUS }, status)}</select>
      ${hackathonSelect(hackathons, hackathon)}
      <select data-filter="origin" aria-label="Where it started">${options({ '': 'Any starting point', ...ORIGIN_LABEL }, origin)}</select></div>
    ${projects.length ? `<div class="grid">${projects.map(projectCard).join('')}</div>`
      : emptyView('No projects match', 'Try a different search, or clear a filter.')}`;
};

pages.project = async (id) => {
  const p = await api('/projects/' + id);
  const memberList = p.members.map(m => `<div class="person-row member">
      ${face(m.user, 'sm')}
      <div class="who"><a class="name" href="#/users/${m.user.id}">${esc(m.user.name)}</a> <span class="muted small">${esc(m.role)}</span></div>
      ${m.user.id === p.owner_id ? '' : m.user.id === ME ? `<button class="btn btn-sm" data-delmember="${ME}">Leave project</button>`
        : p.is_owner ? `<button class="btn btn-sm" data-delmember="${m.user.id}" aria-label="Remove ${esc(m.user.name)}">Remove</button>` : ''}</div>`).join('');

  const roleBlock = (r) => {
    const apps = r.applications || [];
    let actions = '';
    if (p.is_owner) {
      actions = apps.length ? apps.map(a => `<div class="application">
          ${personRow(a.applicant, timeAgo(a.created_at))}
          <p>${esc(a.pitch)}</p>
          ${a.status === 'pending'
            ? `<button class="btn btn-sm btn-primary" data-decide="${a.id}" data-status="accepted">Accept</button>
               <button class="btn btn-sm" data-decide="${a.id}" data-status="rejected">Decline</button>`
            : statusPill(a.status)}
        </div>`).join('') : `<div class="muted small application">No applications yet.</div>`;
    } else if (r.my_application) {
      actions = `<div class="application">Your application: ${statusPill(r.my_application.status)}
        ${r.my_application.status === 'pending' ? `<button class="btn btn-sm" data-withdraw="${r.my_application.id}">Withdraw</button>` : ''}</div>`;
    } else if (!r.filled && !ME) {
      actions = `<div class="application"><a href="#/login">Log in to apply</a></div>`;
    } else if (!r.filled && !p.is_member) {
      actions = `<div class="application">
        <label for="pitch-${r.id}">Introduce yourself <span class="muted">Optional</span></label>
        <textarea id="pitch-${r.id}" class="short" placeholder="What you have built, and what you would work on first"></textarea>
        <button class="btn btn-primary gap-top" data-apply="${r.id}">Send application</button></div>`;
    }
    const ownerRoleActions = p.is_owner ? `<span class="row-actions">
        <button class="text-btn" data-editrole="${r.id}">Edit role</button>
        <button class="text-btn" data-delrole="${r.id}">Delete role</button></span>` : '';
    return `<div class="role" id="role-${r.id}">
      <div class="role-head"><span><b data-rtitle="${r.id}">${esc(r.title)}</b> ${ownerRoleActions}</span>
        ${r.filled ? '<span class="pill completed">Filled</span>' : '<span class="pill recruiting">Open</span>'}</div>
      <div class="muted small" data-rdesc="${r.id}">${esc(r.description)}</div>${actions}</div>`;
  };

  const invitesBlock = p.is_owner && p.invitations.length ? `
      <h3 class="gap-top">Invitations sent</h3>
      ${p.invitations.map(i => `<div class="role person-row">
        ${face(i.invitee, 'sm')}
        <div class="who"><b>${esc(i.invitee.name)}</b> <span class="muted small">as ${esc(i.role_title)}</span></div>
        ${statusPill(i.status === 'declined' ? 'rejected' : i.status)}</div>`).join('')}` : '';

  const ownerControls = p.is_owner ? `
    <section class="card">
      <h2>Manage project</h2>
      <div class="field-row">
        <div><label for="set-status">Status</label>
          <select id="set-status" data-set="status">${options(PROJECT_STATUS, p.status)}</select></div>
        <div><label for="set-vis">Who can see it</label>
          <select id="set-vis" data-set="visibility">${options({ public: 'Everyone', draft: 'Only you (draft)' }, p.visibility)}</select></div>
      </div>
      <form data-form><h3 class="gap-top">Add an open role</h3>
      <div class="field-row">
        <div><label for="role-title">Role</label><input type="text" id="role-title" placeholder="Backend engineer" required></div>
        <div><label for="role-desc">What they would do</label><input type="text" id="role-desc" placeholder="Own the API and the database"></div>
      </div>
      <button class="btn gap-top" id="add-role">Add role</button></form>
      <form data-form><h3 class="gap-top">Invite someone</h3>
      <div class="field-row">
        <div><label for="invite-user">Person</label><select id="invite-user">${(await api('/users')).filter(u => !u.is_me && !p.members.some(m => m.user.id === u.id))
          .map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></div>
        <div><label for="invite-role">Role</label><input type="text" id="invite-role" placeholder="Designer"></div>
      </div>
      <button class="btn gap-top" id="send-invite">Send invitation</button></form>
      ${invitesBlock}
      <div class="row danger-zone">
        <button class="btn btn-danger" data-delproject="${p.id}">Delete project</button>
      </div>
    </section>` : '';

  const updateForm = p.is_member ? `
    <form class="update-form" data-form>
      <textarea id="update-body" required class="short" aria-label="New update" placeholder="What changed since the last update?"></textarea>
      <button class="btn btn-primary gap-top" id="post-update">Post update</button>
    </form>` : '';

  const links = [['GitHub', p.github_url], ['Devpost', p.devpost_url], ['Discord', p.discord_url]].filter(([, url]) => url);
  return `<header class="project-head">
      <div class="row">${statusPill(p.status)}${p.visibility === 'draft' ? DRAFT_PILL : ''}</div>
      <h1>${esc(p.name)}</h1>
      <p class="lead">${esc(p.tagline)}</p>
      <div class="muted small">${p.hackathon_name ? `Started at <a href="#/projects?hackathon=${encodeURIComponent(p.hackathon_name)}">${esc(p.hackathon_name)}</a>` : ORIGIN_LABEL[p.origin] || ''} · ${count(p.follower_count, 'follower')}</div>
      <div class="row gap-top">
        ${p.is_owner ? `<a class="btn" href="#/projects/${p.id}/edit">Edit details</a>` : ''}
        ${p.is_member ? '' : `<button class="btn" data-pfollow="${p.id}" aria-pressed="${!!p.is_following}">${p.is_following ? 'Following' : 'Follow'}</button>`}
        ${links.map(([label, url]) => `<a href="${esc(url)}" target="_blank" rel="noopener">${label}</a>`).join('')}
        ${ME && !p.is_owner ? reportButton('project', p.id, p.name) : ''}
      </div>
    </header>
    <div class="project-layout">
      <div>
        ${p.description ? `<p class="prose">${esc(p.description)}</p>` : ''}
        <div>${chips(p.tags)}</div>
        ${p.roles.length ? `<h2 class="section-h">Roles</h2>${p.roles.map(roleBlock).join('')}` : ''}
        <h2 class="section-h">Updates</h2>
        ${updateForm}
        ${p.updates.length ? p.updates.map(postCard).join('') : emptyView('No updates yet', p.is_member ? 'Tell followers what you are working on.' : 'Follow the project to hear about the first one.')}
      </div>
      <aside><section class="card"><h2>Team</h2>${memberList}</section>${ownerControls}</aside>
    </div>`;
};

pages.projectEdit = async (id) => {
  const p = await api('/projects/' + id);
  if (!p.is_owner) return emptyView('Only the owner can edit this project');
  return `<div class="column"><div class="page-title"><h1>Edit ${esc(p.name)}</h1></div>
    <form data-form data-editing-project="${p.id}">
      <label for="pr-name">Project name *</label><input type="text" id="pr-name" required value="${esc(p.name)}">
      <label for="pr-tagline">Tagline</label><input type="text" id="pr-tagline" value="${esc(p.tagline)}">
      <label for="pr-desc">Description</label><textarea id="pr-desc">${esc(p.description)}</textarea>
      <div class="field-row">
        <div><label for="pr-origin">Where it started</label><select id="pr-origin">${options(ORIGIN_LABEL, p.origin)}</select></div>
        <div><label for="pr-tags">Tags (comma separated)</label><input type="text" id="pr-tags" value="${esc(p.tags)}"></div>
      </div>
      <div class="field-row">
        <div><label for="pr-github">GitHub URL</label><input type="url" id="pr-github" value="${esc(p.github_url)}"></div>
        <div><label for="pr-devpost">Devpost URL</label><input type="url" id="pr-devpost" value="${esc(p.devpost_url)}"></div>
      </div>
      <div class="field-row">
        <div><label for="pr-discord">Discord invite</label><input type="url" id="pr-discord" value="${esc(p.discord_url)}"></div>
        <div><label for="pr-hackathon">Hackathon where it started</label><input type="text" id="pr-hackathon" value="${esc(p.hackathon_name)}"></div>
      </div>
      <div class="form-error" role="alert" id="pr-error"></div>
      <button class="btn btn-primary" id="pr-save">Save changes</button>
      <a class="btn" href="#/projects/${p.id}">Cancel</a>
    </form></div>`;
};

pages.user = async (id) => {
  const u = await api('/users/' + id);
  return `<div class="profile-head">
      ${face(u, 'lg')}
      <div class="info">
        <h1>${esc(u.name)} <span class="muted handle">@${esc(u.handle)}</span></h1>
        <div class="muted">${esc(u.headline)}</div>
        ${u.bio ? `<p class="prose">${esc(u.bio)}</p>` : ''}
        <div>${chips(u.skills)}</div>
        <div class="muted small gap-top">${[AVAIL_LABEL[u.availability], esc(u.location), count(u.followers, 'follower'), `${u.following} following`].filter(Boolean).join(' · ')}</div>
        ${u.github_url ? `<div class="gap-top"><a href="${esc(u.github_url)}" target="_blank" rel="noopener">GitHub</a></div>` : ''}
      </div>
      ${u.is_me ? `<a class="btn" href="#/edit-profile">Edit profile</a>` : `
      <div class="row">
        <a class="btn btn-primary" href="#/messages/${u.id}">Message</a>
        ${followButton(u)}
        ${ME ? `${reportButton('user', u.id, u.name)}<button class="text-btn" data-block="${u.id}">Block</button>` : ''}
      </div>`}
    </div>
    <h2 class="section-h">Projects</h2>
    ${u.projects.length ? `<div class="grid">${u.projects.map(projectCard).join('')}</div>` : emptyView('No projects yet')}
    <h2 class="section-h">Posts</h2>
    <div class="narrow">${u.posts.length ? u.posts.map(postCard).join('') : emptyView('No posts yet')}</div>`;
};

pages.editProfile = async () => {
  const [u, blocked] = await Promise.all([api('/users/' + ME), api('/blocks')]);
  return `<div class="column"><div class="page-title"><h1>Edit profile</h1></div>
    <form data-form>
      <label for="ep-name">Name *</label><input type="text" id="ep-name" required value="${esc(u.name)}">
      <label for="ep-headline">Headline</label><input type="text" id="ep-headline" value="${esc(u.headline)}">
      <label for="ep-bio">Bio</label><textarea id="ep-bio">${esc(u.bio)}</textarea>
      <div class="field-row">
        <div><label for="ep-skills">Skills (comma separated)</label><input type="text" id="ep-skills" value="${esc(u.skills)}"></div>
        <div><label for="ep-location">Location</label><input type="text" id="ep-location" value="${esc(u.location)}"></div>
      </div>
      <div class="field-row">
        <div><label for="ep-github">GitHub URL</label><input type="url" id="ep-github" value="${esc(u.github_url)}"></div>
        <div><label for="ep-avail">Availability</label><select id="ep-avail">
          ${options(AVAIL_LABEL, u.availability)}
        </select></div>
      </div>
      <div class="form-error" role="alert" id="ep-error"></div>
      <button class="btn btn-primary" id="ep-save">Save profile</button>
      <a class="btn" href="#/users/${ME}">Cancel</a>
    </form>
    ${blocked.length ? `<h2 class="section-h">People you blocked</h2><div class="card">${blocked.map(b => `<div class="person-row">
      <div class="who"><b>${esc(b.name)}</b> <span class="muted small">@${esc(b.handle)}</span></div>
      <button class="btn btn-sm" data-unblock="${b.id}" aria-label="Unblock ${esc(b.name)}">Unblock</button></div>`).join('')}</div>` : ''}</div>`;
};

pages.login = async () => `<form class="card auth" data-auth="login">
    <h1>Log in</h1>
    <label for="au-email">Email</label><input type="email" id="au-email" name="email" autocomplete="email" required>
    <label for="au-password">Password</label><input type="password" id="au-password" name="password" autocomplete="current-password" required>
    <div class="form-error" role="alert"></div>
    <button class="btn btn-primary">Log in</button>
    <p class="small">New here? <a href="#/signup">Sign up</a></p>
  </form>`;

pages.signup = async () => `<form class="card auth" data-auth="signup">
    <h1>Sign up</h1>
    <label for="au-name">Name</label><input type="text" id="au-name" name="name" autocomplete="name" maxlength="80" required>
    <label for="au-handle">Username</label><input type="text" id="au-handle" name="handle" autocomplete="username" autocapitalize="none"
      minlength="3" maxlength="20" pattern="[A-Za-z0-9_]+" title="Letters, numbers and underscores" required>
    <label for="au-email">Email</label><input type="email" id="au-email" name="email" autocomplete="email" required>
    <div class="muted small">Only used to log in. Other people never see it.</div>
    <label for="au-password">Password</label><input type="password" id="au-password" name="password" autocomplete="new-password" minlength="8" required>
    <div class="muted small">At least 8 characters</div>
    <div class="form-error" role="alert"></div>
    <button class="btn btn-primary">Create account</button>
    <p class="small">Already have an account? <a href="#/login">Log in</a></p>
  </form>`;

pages.reports = async () => {
  const reports = await api('/admin/reports');
  return `<div class="page-title"><h1>Reports</h1></div>
    ${reports.length ? `<div class="stack">${reports.map(r => `<article class="card">
      <div class="muted small">${esc(r.reporter.name)} reported ${r.target_type === 'user' ? '' : `a ${esc(r.target_type)} by `}<b>${esc(r.author.name)}</b> (@${esc(r.author.handle)}${r.author.suspended ? ', suspended' : ''}) · ${timeAgo(r.created_at)}</div>
      <p><b>Reason:</b> ${esc(r.reason)}</p>
      <blockquote class="snapshot">${esc(r.snapshot)}</blockquote>
      <div class="row">
        <button class="btn btn-sm" data-decidereport="${r.id}" data-action="dismiss">Dismiss</button>
        ${['post', 'comment'].includes(r.target_type) ? `<button class="btn btn-sm btn-danger" data-decidereport="${r.id}" data-action="remove">Delete ${esc(r.target_type)}</button>` : ''}
        <button class="btn btn-sm btn-danger" data-decidereport="${r.id}" data-action="suspend">Suspend ${esc(r.author.name)}</button>
      </div></article>`).join('')}</div>` : emptyView('No open reports')}`;
};

pages.create = async (tab = 'post') => {
  const myProfile = await api('/users/' + ME);
  const memberProjects = myProfile.projects;
  return `<div class="column"><div class="page-title"><h1>${tab === 'post' ? 'Write a post' : 'Add a project'}</h1></div>
    <div class="seg">
      <button class="${tab === 'post' ? 'active' : ''}" aria-pressed="${tab === 'post'}" data-ctab="post">Post</button>
      <button class="${tab === 'project' ? 'active' : ''}" aria-pressed="${tab === 'project'}" data-ctab="project">Project</button>
    </div>
    ${tab === 'post' ? `
    <form data-form>
      <label for="p-kind">Type of post</label>
      <select id="p-kind">
        <option value="post">General post</option>
        <option value="teammates">Looking for teammates</option>
        ${memberProjects.length ? '<option value="update">Project update</option>' : ''}
        <option value="launch">Launch</option>
      </select>
      <div id="p-project-wrap" class="hidden">
        <label for="p-project">Project</label>
        <select id="p-project">${memberProjects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
      </div>
      <label for="p-body">Your post</label>
      <textarea id="p-body" required placeholder="Looking for a designer and an ML person for HackGT"></textarea>
      <div class="field-row">
        <div><label for="p-link">Link (optional)</label><input type="url" id="p-link" placeholder="https://…"></div>
        <div><label for="p-link-label">Text for the link</label><input type="text" id="p-link-label" placeholder="HackGT, Oct 17–19"></div>
      </div>
      <label for="p-vis">Who can see it</label>
      <select id="p-vis"><option value="public">Everyone</option>
        <option value="draft">Only you (draft)</option></select>
      <div class="form-error" role="alert" id="p-error"></div>
      <button class="btn btn-primary" id="p-submit">Publish post</button>
    </form>` : `
    <form data-form>
      <label for="pr-name">Project name *</label><input type="text" id="pr-name" required placeholder="MergeMate">
      <label for="pr-tagline">Tagline</label><input type="text" id="pr-tagline" placeholder="Resolves merge conflicts with you">
      <label for="pr-desc">Description</label><textarea id="pr-desc" placeholder="What it does, how it started, what comes next"></textarea>
      <div class="field-row">
        <div><label for="pr-status">Status</label><select id="pr-status">
          ${options(PROJECT_STATUS, 'active')}</select></div>
        <div><label for="pr-origin">Where it started</label><select id="pr-origin">${options(ORIGIN_LABEL)}</select></div>
      </div>
      <div class="field-row">
        <div><label for="pr-tags">Tags (comma separated)</label><input type="text" id="pr-tags" placeholder="ai,devtools"></div>
        <div><label for="pr-vis">Who can see it</label><select id="pr-vis"><option value="public">Everyone</option>
          <option value="draft">Only you (draft)</option></select></div>
      </div>
      <div class="field-row">
        <div><label for="pr-github">GitHub URL</label><input type="url" id="pr-github" placeholder="https://github.com/…"></div>
        <div><label for="pr-devpost">Devpost URL</label><input type="url" id="pr-devpost" placeholder="https://devpost.com/software/…"></div>
      </div>
      <div class="field-row">
        <div><label for="pr-discord">Discord invite</label><input type="url" id="pr-discord" placeholder="https://discord.gg/…"></div>
        <div><label for="pr-hackathon">Hackathon where it started</label><input type="text" id="pr-hackathon" placeholder="HackMIT 2025"></div>
      </div>
      <div class="form-error" role="alert" id="pr-error"></div>
      <button class="btn btn-primary" id="pr-submit">Create project</button>
    </form>`}</div>`;
};

pages.messages = async (otherId) => {
  const threads = await api('/messages');
  const picked = !!otherId;
  if (!otherId && threads.length) otherId = threads[0].user.id;
  let chat = emptyView('No messages yet', 'Find someone on the <a href="#/people">People</a> page and say hello.');
  if (otherId) {
    const t = await api('/messages/' + otherId);
    chat = `<div class="card chat-card"><a class="back" href="#/messages">All messages</a>
      <div class="person-row chat-head">
        ${face(t.user)}
        <div class="who"><div class="name"><a href="#/users/${t.user.id}">${esc(t.user.name)}</a></div><div class="muted small">${esc(t.user.headline)}</div></div>
      </div>
      <div class="chat-log" id="chat-log" role="log" aria-label="Messages with ${esc(t.user.name)}" tabindex="0">
        ${t.messages.length ? t.messages.map(m => `<div class="bubble ${m.sender_id === ME ? 'mine' : 'theirs'}"><span class="sr">${m.sender_id === ME ? 'You' : esc(t.user.name)}: </span>${esc(m.body)}<time>${timeAgo(m.created_at)}</time>${m.sender_id === ME ? '' : reportButton('message', m.id, t.user.name)}</div>`).join('')
          : `<div class="empty">This is the start of your conversation with ${esc(t.user.name)}.</div>`}
      </div>
      <form class="chat-input" id="chat-form" data-other="${t.user.id}">
        <input type="text" id="chat-body" aria-label="Message" placeholder="Write a message" autocomplete="off">
        <button class="btn btn-primary">Send</button>
      </form>
    </div>`;
  }
  return `<div class="page-title"><h1>Messages</h1></div>
    <div class="${threads.length ? `msg-layout ${picked ? 'picked' : ''}` : 'column'}">
      ${threads.length ? `<nav aria-label="Conversations">${threads.map(t => `<a class="thread-item ${t.user.id == otherId ? 'active' : ''}" ${t.user.id == otherId ? 'aria-current="page"' : ''} href="#/messages/${t.user.id}">
          ${face(t.user, 'sm')}
          <span class="who"><b>${esc(t.user.name)}</b>${t.unread && t.user.id != otherId ? ` <span class="badge">${t.unread}</span>` : ''}
            <span class="preview">${esc(t.last.body)}</span></span></a>`).join('')}</nav>` : ''}
      ${chat}
    </div>`;
};

pages.notifications = async () => {
  const [notifs, invites] = await Promise.all([api('/notifications'), api('/invitations')]);
  api('/notifications/read', { method: 'POST' }).then(refreshBadges);
  return `<div class="page-title"><h1>Notifications</h1></div>
    ${inviteCard(invites)}
    ${notifs.length ? `<div>${notifs.map(n => `
      <a class="notif ${n.read ? '' : 'unread'}" href="${esc(n.href || '#/feed')}">
        ${face(n.actor || { name: 'BuildersHub' }, 'sm')}
        <div>${esc(n.text)}<div class="muted small">${timeAgo(n.created_at)}</div></div>
      </a>`).join('')}</div>` : (invites.length ? '' : emptyView('No notifications yet', 'Applications, invitations and new followers show up here.'))}`;
};

// A refresh rebuilds the page. Remember what was typed and which control had focus.
const keyOf = (el) => {
  if (el.id) return '#' + CSS.escape(el.id);
  const owner = el.closest('[data-commentpost]');
  const own = [...el.attributes].filter((a) => a.name.startsWith('data-') && a.name !== 'data-busy').map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
  return own || (owner ? `[data-commentpost="${owner.dataset.commentpost}"] ${el.localName}` : null);
};
function keepTyping() {
  const typed = [...$app.querySelectorAll('textarea, input')].filter((el) => el.value !== el.defaultValue && keyOf(el)).map((el) => [keyOf(el), el.value]);
  const focused = $app.contains(document.activeElement) && keyOf(document.activeElement);
  return () => {
    for (const [key, value] of typed) { const el = $app.querySelector(key); if (el) el.value = value; }
    if (focused) $app.querySelector(focused)?.focus({ preventScroll: true });
  };
}

// ---------- router ----------
let shown = null;
let turn = 0;
async function route() {
  const mine = ++turn;
  const hash = location.hash || '#/feed';
  const [pathPart, queryPart] = hash.slice(1).split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const [page, arg, sub] = parts;
  const query = new URLSearchParams(queryPart || '');
  document.querySelectorAll('.nav a').forEach(a => {
    const active = a.dataset.nav === (page || 'feed') || (a.dataset.nav === 'people' && page === 'users');
    a.classList.toggle('active', active);
    active ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  const fresh = hash !== shown;
  if (fresh) $app.innerHTML = loadingView();
  let html;
  try {
    switch (page || 'feed') {
      case 'feed': html = await pages.feed(); break;
      case 'people': html = await pages.people(query); break;
      case 'projects':
        if (arg && sub === 'edit') html = await pages.projectEdit(arg);
        else if (arg) html = await pages.project(arg);
        else html = await pages.projects(query);
        break;
      case 'users': html = await pages.user(arg); break;
      case 'edit-profile': html = await pages.editProfile(); break;
      case 'create': html = await pages.create((query.get('tab') || 'post').replace(/[^a-z]/g, '')); break;
      case 'messages': html = await pages.messages(arg ? Number(arg) : null); break;
      case 'login': html = await pages.login(); break;
      case 'signup': html = await pages.signup(); break;
      case 'reports': html = await pages.reports(); break;
      case 'notifications': html = await pages.notifications(); break;
      default: html = emptyView('Page not found', '<a href="#/feed">Back home</a>');
    }
  } catch (err) {
    html = errorView(err);
  }
  if (mine !== turn) return;
  const restore = fresh ? null : keepTyping();
  $app.innerHTML = html;
  const heading = $app.querySelector('h1');
  if (restore) restore();
  else if (shown !== null) { // not on the first page: the browser handles that one
    window.scrollTo(0, 0);
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  }
  shown = hash;
  document.title = (heading ? heading.firstChild.textContent.trim() + ' · ' : '') + 'BuildersHub';
  const log = document.getElementById('chat-log');
  if (log) log.scrollTop = log.scrollHeight;
  refreshBadges();
}

const curProjectId = () => location.hash.slice(1).split('?')[0].split('/').filter(Boolean)[1];

// ---------- event delegation ----------
document.addEventListener('click', async (e) => {
  const t = e.target.closest(
    '[data-report],[data-block],[data-unblock],[data-decidereport],#log-out,[data-follow],[data-pfollow],[data-apply],[data-withdraw],[data-decide],[data-invite],' +
    '[data-ctab],[data-publish],[data-editpost],[data-delpost],' +
    '[data-editcomment],[data-delcomment],[data-editrole],[data-delrole],[data-delproject],[data-delmember],' +
    '#add-role,#send-invite,#post-update,#p-submit,#pr-submit,#pr-save,#ep-save');
  if (!t || t.dataset.busy || (t.form && t.form.matches('[data-form]') && !t.form.reportValidity())) return;
  t.dataset.busy = '1';
  try {
    if (t.id === 'log-out') {
      await api('/auth/logout', { method: 'POST' });
      setAccount({ user: null, demo: DEMO }); renderAccount();
      location.hash = '#/feed'; route();
    } else if (t.dataset.report) {
      if (!await ask({ title: `Report this ${t.dataset.report === 'user' ? 'person' : t.dataset.report}`, ok: 'Send report',
        fields: [{ name: 'reason', label: 'What is wrong? Only the admins see your answer.', long: true, required: true, max: 1000 }],
        run: ({ reason }) => api('/reports', { method: 'POST', body: { target_type: t.dataset.report, target_id: Number(t.dataset.id), reason } }) })) return;
      toast('Thanks. An admin will look at it.');
    } else if (t.dataset.block) {
      if (!await ask({ title: 'Block this person?', text: 'You will not see each other or be able to message. You can undo this from Edit profile.', ok: 'Block', danger: true, run: () => api(`/users/${t.dataset.block}/block`, { method: 'POST' }) })) return;
      toast('Blocked'); location.hash = '#/people';
    } else if (t.dataset.unblock) {
      await api(`/users/${t.dataset.unblock}/block`, { method: 'DELETE' });
      toast('Unblocked'); route();
    } else if (t.dataset.decidereport) {
      const { action } = t.dataset;
      const run = () => api(`/admin/reports/${t.dataset.decidereport}`, { method: 'POST', body: { action } });
      if (action !== 'suspend') await run();
      else if (!await ask({ title: 'Suspend this account?', text: 'They will be logged out and their posts hidden.', ok: 'Suspend account', danger: true, run })) return;
      toast({ dismiss: 'Report dismissed', remove: 'Deleted', suspend: 'Account suspended' }[action]); route();
    } else if (t.dataset.follow) {
      const r = await api(`/users/${t.dataset.follow}/follow`, { method: 'POST' });
      toast(r.following ? 'Following' : 'Unfollowed'); route();
    } else if (t.dataset.pfollow) {
      const r = await api(`/projects/${t.dataset.pfollow}/follow`, { method: 'POST' });
      toast(r.following ? 'Following. You will get its updates.' : 'Unfollowed project'); route();
    } else if (t.dataset.apply) {
      const pitch = document.getElementById('pitch-' + t.dataset.apply).value;
      await api(`/roles/${t.dataset.apply}/apply`, { method: 'POST', body: { pitch } });
      toast('Application sent'); route();
    } else if (t.dataset.withdraw) {
      await api(`/applications/${t.dataset.withdraw}`, { method: 'DELETE' });
      toast('Application withdrawn'); route();
    } else if (t.dataset.decide) {
      await api(`/applications/${t.dataset.decide}`, { method: 'PATCH', body: { status: t.dataset.status } });
      toast(t.dataset.status === 'accepted' ? 'Application accepted' : 'Application declined'); route();
    } else if (t.dataset.invite) {
      await api(`/invitations/${t.dataset.invite}`, { method: 'PATCH', body: { status: t.dataset.status } });
      toast(t.dataset.status === 'accepted' ? 'You joined the team' : 'Invitation declined'); route();
    } else if (t.dataset.ctab) {
      location.hash = '#/create?tab=' + t.dataset.ctab;
    } else if (t.dataset.publish) {
      await api(`/posts/${t.dataset.publish}`, { method: 'PATCH', body: { visibility: 'public' } });
      toast('Published'); route();
    } else if (t.dataset.editpost) {
      const id = t.dataset.editpost;
      const bodyEl = document.querySelector(`[data-pbody="${id}"]`);
      inlineEdit(bodyEl, bodyEl.textContent, async (v) => {
        await api(`/posts/${id}`, { method: 'PATCH', body: { body: v } });
        toast('Post updated'); route();
      });
    } else if (t.dataset.delpost) {
      if (!await ask({ title: 'Delete this post?', text: 'This also deletes its comments.', ok: 'Delete post', danger: true, run: () => api(`/posts/${t.dataset.delpost}`, { method: 'DELETE' }) })) return;
      toast('Post deleted'); route();
    } else if (t.dataset.editcomment) {
      const id = t.dataset.editcomment;
      const el = document.querySelector(`[data-cbody="${id}"]`);
      inlineEdit(el, el.textContent, async (v) => {
        await api(`/comments/${id}`, { method: 'PATCH', body: { body: v } });
        toast('Comment updated'); route();
      });
    } else if (t.dataset.delcomment) {
      if (!await ask({ title: 'Delete this comment?', ok: 'Delete comment', danger: true, run: () => api(`/comments/${t.dataset.delcomment}`, { method: 'DELETE' }) })) return;
      toast('Comment deleted'); route();
    } else if (t.dataset.editrole) {
      const id = t.dataset.editrole;
      const titleEl = document.querySelector(`[data-rtitle="${id}"]`);
      if (!await ask({ title: 'Edit role', ok: 'Save', fields: [
        { name: 'title', label: 'Role', value: titleEl.textContent, required: true, max: 80 },
        { name: 'description', label: 'What they would do', value: document.querySelector(`[data-rdesc="${id}"]`).textContent, long: true, max: 500 }],
      run: (answer) => api(`/roles/${id}`, { method: 'PATCH', body: answer }) })) return;
      toast('Role updated'); route();
    } else if (t.dataset.delrole) {
      if (!await ask({ title: 'Delete this role?', text: 'This also deletes its applications.', ok: 'Delete role', danger: true, run: () => api(`/roles/${t.dataset.delrole}`, { method: 'DELETE' }) })) return;
      toast('Role deleted'); route();
    } else if (t.dataset.delproject) {
      if (!await ask({ title: 'Delete this project?', text: 'This also deletes its roles, applications and updates. You cannot undo this.', ok: 'Delete project', danger: true, run: () => api(`/projects/${t.dataset.delproject}`, { method: 'DELETE' }) })) return;
      toast('Project deleted'); location.hash = '#/projects';
    } else if (t.dataset.delmember) {
      const leaving = Number(t.dataset.delmember) === ME;
      if (!await ask({ title: leaving ? 'Leave this project?' : 'Remove this person?', text: leaving ? 'Your role opens up again.' : 'Their role opens up again.', ok: leaving ? 'Leave project' : 'Remove member', danger: true, run: () => api(`/projects/${curProjectId()}/members/${t.dataset.delmember}`, { method: 'DELETE' }) })) return;
      toast(leaving ? 'You left the project' : 'Removed from the project'); route();
    } else if (t.id === 'add-role') {
      await api(`/projects/${curProjectId()}/roles`, {
        method: 'POST',
        body: { title: document.getElementById('role-title').value, description: document.getElementById('role-desc').value },
      });
      t.form.reset(); toast('Role added'); route();
    } else if (t.id === 'send-invite') {
      await api(`/projects/${curProjectId()}/invite`, {
        method: 'POST',
        body: { user_id: Number(document.getElementById('invite-user').value), role_title: document.getElementById('invite-role').value || 'Member' },
      });
      t.form.reset(); toast('Invitation sent'); route();
    } else if (t.id === 'post-update') {
      await api('/posts', { method: 'POST', body: { body: document.getElementById('update-body').value, kind: 'update', project_id: Number(curProjectId()) } });
      t.form.reset(); toast('Update posted'); route();
    } else if (t.id === 'p-submit') {
      const kind = document.getElementById('p-kind').value;
      const body = {
        body: document.getElementById('p-body').value, kind,
        visibility: document.getElementById('p-vis').value,
        link_url: document.getElementById('p-link').value,
        link_label: document.getElementById('p-link-label').value,
        project_id: ['update', 'launch'].includes(kind)
          ? Number(document.getElementById('p-project').value) || null : null,
      };
      try {
        await api('/posts', { method: 'POST', body });
        toast(body.visibility === 'draft' ? 'Draft saved' : 'Posted');
        location.hash = body.visibility === 'draft' ? '#/users/' + ME : '#/feed';
      } catch (err) { document.getElementById('p-error').textContent = err.message; }
      return;
    } else if (t.id === 'pr-submit' || t.id === 'pr-save') {
      const body = {
        name: document.getElementById('pr-name').value,
        tagline: document.getElementById('pr-tagline').value,
        description: document.getElementById('pr-desc').value,
        origin: document.getElementById('pr-origin').value,
        tags: document.getElementById('pr-tags').value,
        github_url: document.getElementById('pr-github').value,
        devpost_url: document.getElementById('pr-devpost').value,
        discord_url: document.getElementById('pr-discord').value,
        hackathon_name: document.getElementById('pr-hackathon').value,
      };
      try {
        if (t.id === 'pr-submit') {
          body.status = document.getElementById('pr-status').value;
          body.visibility = document.getElementById('pr-vis').value;
          const p = await api('/projects', { method: 'POST', body });
          toast('Project created'); location.hash = '#/projects/' + p.id;
        } else {
          const id = document.querySelector('[data-editing-project]').dataset.editingProject;
          await api('/projects/' + id, { method: 'PATCH', body });
          toast('Project saved'); location.hash = '#/projects/' + id;
        }
      } catch (err) { document.getElementById('pr-error').textContent = err.message; }
      return;
    } else if (t.id === 'ep-save') {
      const body = {
        name: document.getElementById('ep-name').value,
        headline: document.getElementById('ep-headline').value,
        bio: document.getElementById('ep-bio').value,
        skills: document.getElementById('ep-skills').value,
        location: document.getElementById('ep-location').value,
        github_url: document.getElementById('ep-github').value,
        availability: document.getElementById('ep-avail').value,
      };
      try {
        await api('/users/' + ME, { method: 'PATCH', body });
        toast('Profile saved'); await loadAccount(); location.hash = '#/users/' + ME;
      } catch (err) { document.getElementById('ep-error').textContent = err.message; }
      return;
    }
  } catch (err) { toast(err.message, true); } finally { delete t.dataset.busy; }
});

document.addEventListener('change', async (e) => {
  if (e.target.dataset.set) {
    const { value } = e.target;
    const save = () => api(`/projects/${curProjectId()}`, { method: 'PATCH', body: { [e.target.dataset.set]: value } });
    try {
      if (e.target.dataset.set === 'status') await save();
      else if (!await ask({
        title: value === 'draft' ? 'Hide this project?' : 'Show this project to everyone?',
        text: value === 'draft' ? 'Only you will see it. Teammates and followers lose access until you change it back.' : 'Anyone can find it and apply to its roles.',
        ok: value === 'draft' ? 'Hide project' : 'Show project', run: save })) return route();
      toast('Saved');
    } catch (err) { toast(err.message, true); }
    route();
  }
  if (e.target.dataset.filter) location.hash = hashWith(e.target.dataset.filter, e.target.value);
  if (e.target.id === 'p-kind') {
    const wrap = document.getElementById('p-project-wrap');
    wrap.classList.toggle('hidden', !['update', 'launch'].includes(e.target.value) || !document.getElementById('p-project').options.length);
  }
  if (e.target.id === 'p-vis') document.getElementById('p-submit').textContent = e.target.value === 'draft' ? 'Save draft' : 'Publish post';
});

document.addEventListener('input', (e) => {
  const page = e.target.dataset.search;
  if (page) {
    clearTimeout(e.target._t);
    e.target._t = setTimeout(async () => {
      const q = e.target.value.trim();
      history.replaceState(null, '', hashWith('q', q));
      shown = location.hash;
      // re-render only the results, keep the input focused
      let html;
      try { html = await pages[page](hashParams()); } catch (err) { return toast(err.message, true); }
      // A slower, older search must not replace a newer one or another page.
      if (!e.target.isConnected || e.target.value.trim() !== q) return;
      const tmp = document.createElement('div'); tmp.innerHTML = html;
      const currentGrid = $app.querySelector('.grid, .empty');
      const newGrid = tmp.querySelector('.grid, .empty');
      if (currentGrid && newGrid) currentGrid.replaceWith(newGrid);
    }, 250);
  }
});

document.addEventListener('submit', async (e) => {
  if (e.target.matches('[data-form]')) return e.preventDefault(); // its button does the work
  if (e.target.dataset.auth) {
    e.preventDefault();
    const form = e.target;
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      setAccount(await api('/auth/' + form.dataset.auth, { method: 'POST', body: Object.fromEntries(new FormData(form)) }));
      renderAccount();
      const next = sessionStorage.getItem('bh_next') || '#/feed';
      sessionStorage.removeItem('bh_next');
      if (form.dataset.auth === 'signup') toast('Welcome. Add your skills so teammates can find you.');
      location.hash = form.dataset.auth === 'signup' ? '#/edit-profile' : next;
    } catch (err) {
      form.querySelector('.form-error').textContent = err.message;
      button.disabled = false;
    }
  } else if (e.target.id === 'chat-form') {
    e.preventDefault();
    const input = document.getElementById('chat-body');
    if (!input.value.trim()) return;
    try {
      await api('/messages/' + e.target.dataset.other, { method: 'POST', body: { body: input.value } });
      input.value = ''; route();
    } catch (err) { toast(err.message, true); }
  } else if (e.target.dataset.commentpost) {
    e.preventDefault();
    const input = e.target.querySelector('input');
    if (!input.value.trim()) return;
    try {
      await api(`/posts/${e.target.dataset.commentpost}/comments`, { method: 'POST', body: { body: input.value } });
      input.value = ''; route();
    } catch (err) { toast(err.message, true); }
  }
});

// ---------- badges & user switcher ----------
async function refreshBadges() {
  if (!ME) return;
  try {
    const b = await api('/badges');
    for (const k of ['messages', 'notifications']) {
      const el = document.getElementById('badge-' + k);
      el.textContent = b[k];
      el.classList.toggle('hidden', !b[k]);
    }
  } catch { /* non-fatal */ }
}

async function loadAccount() {
  setAccount(await api('/auth/me'));
  await renderAccount();
}

async function renderAccount() {
  document.querySelectorAll('[data-members]').forEach((el) => el.classList.toggle('hidden', !ME));
  const box = document.getElementById('account');
  box.innerHTML = ME ? `
      ${ACCOUNT.is_admin ? '<a href="#/reports">Reports</a>' : ''}
      <a href="#/users/${ME}" aria-label="Your profile">${face(ACCOUNT, 'sm')}</a>
      <button class="text-btn" id="log-out">Log out</button>`
    : `<a class="btn btn-sm" href="#/login">Log in</a> <a class="btn btn-primary btn-sm" href="#/signup">Sign up</a>`;
  if (DEMO) await renderDemoSwitcher(box);
}

// Demo mode only: step into any sample person's account to see both sides of a flow.
async function renderDemoSwitcher(box) {
  const people = await api('/auth/demo');
  const select = document.createElement('select');
  select.id = 'user-switcher';
  select.setAttribute('aria-label', 'Demo: view as');
  select.innerHTML = '<option value="">Demo: view as</option>' + people.map((u) =>
    `<option value="${u.id}" ${u.id === ME ? 'selected' : ''}>${esc(u.name)}</option>`).join('');
  select.onchange = async () => {
    if (!select.value) return;
    try {
      setAccount(await api('/auth/demo', { method: 'POST', body: { user_id: Number(select.value) } }));
      await renderAccount();
      toast(`Now viewing as ${ACCOUNT.name}`);
      if (/^#\/(login|signup)/.test(location.hash)) location.hash = '#/feed'; else route();
    } catch (err) { toast(err.message, true); }
  };
  box.querySelector('#user-switcher')?.remove();
  box.append(select);
}

window.addEventListener('hashchange', route);
loadAccount().then(route).catch(err => { $app.innerHTML = errorView(err); });
