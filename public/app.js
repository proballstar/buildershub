/* BuildersHub SPA — hash-routed, no build step. */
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
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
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
  return `<div class="error-box"><b>Something went wrong.</b> ${esc(err.message)}
    <div style="margin-top:8px"><button class="btn btn-sm" onclick="route()">Retry</button></div></div>`;
}
function emptyView(emoji, title, hint) {
  return `<div class="empty card"><div class="big">${emoji}</div><b>${esc(title)}</b><div class="small">${hint || ''}</div></div>`;
}

function chips(csv) { return (csv || '').split(',').filter(Boolean).map(t => `<span class="chip">${esc(t.trim())}</span>`).join(''); }
function statusPill(s) { return `<span class="pill ${s}">${s}</span>`; }

const AVAIL_LABEL = {
  both: '🟢 Open to hackathons & projects',
  hackathons: '🟢 Open to hackathons',
  projects: '🟢 Open to projects',
  unavailable: '⚪ Not available right now',
};
const ORIGIN_LABEL = { hackathon: '🏆 Hackathon', side_project: '🌱 Side project', coursework: '🎓 Coursework', startup: '🚀 Startup' };

const KIND_TAGS = {
  teammates: '<span class="kind-tag kind-teammates">Looking for teammates</span>',
  update: '<span class="kind-tag kind-update">Project update</span>',
  launch: '<span class="kind-tag kind-launch">Launch</span>',
};

function personRow(u, sub) {
  return `<div class="person-row">
    <a class="avatar" href="#/users/${u.id}">${esc(u.avatar)}</a>
    <div class="who">
      <div class="name"><a href="#/users/${u.id}" style="color:inherit">${esc(u.name)}</a> <span class="muted small">@${esc(u.handle)}</span></div>
      <div class="muted small">${esc(sub ?? u.headline ?? '')}</div>
    </div>`;
}

const reportButton = (type, id) =>
  `<button class="text-btn" data-report="${type}" data-id="${id}">Report</button>`;

function commentBlock(p) {
  const items = p.comments.map(c => `<div class="comment" id="comment-${c.id}">
      <a class="avatar sm" href="#/users/${c.author.id}">${esc(c.author.avatar)}</a>
      <div class="comment-body">
        <b class="small">${esc(c.author.name)}</b> <span class="muted small">· ${timeAgo(c.created_at)}</span>
        <div class="small" data-cbody="${c.id}">${esc(c.body)}</div>
      </div>
      ${c.is_mine ? `<span class="row-actions">
        <button class="icon-btn" data-editcomment="${c.id}" title="Edit">✏️</button>
        <button class="icon-btn" data-delcomment="${c.id}" title="Delete">🗑️</button></span>`
      : ME ? `<span class="row-actions">${p.is_mine ? `<button class="icon-btn" data-delcomment="${c.id}" title="Delete">🗑️</button>` : ''}
        ${reportButton('comment', c.id)}</span>` : ''}
    </div>`).join('');
  return `<div class="comments">
    ${items}
    ${ME ? `<form class="comment-form" data-commentpost="${p.id}">
      <input type="text" placeholder="Add a comment…" aria-label="Add a comment" autocomplete="off">
      <button class="btn btn-sm">Reply</button>
    </form>` : ''}
  </div>`;
}

function postCard(p) {
  const mineActions = p.is_mine ? `<span class="row-actions">
      ${p.visibility === 'draft' ? `<button class="btn btn-sm btn-primary" data-publish="${p.id}">Publish</button>` : ''}
      <button class="icon-btn" data-editpost="${p.id}" title="Edit">✏️</button>
      <button class="icon-btn" data-delpost="${p.id}" title="Delete">🗑️</button>
    </span>` : ME ? `<span class="row-actions">${reportButton('post', p.id)}</span>` : '';
  return `<article class="card post" id="post-${p.id}">
    <div class="post-head">
      ${personRow(p.author, `${timeAgo(p.created_at)}`)}</div>
      ${p.visibility === 'draft' ? '<span class="pill paused">draft — only you</span>' : (KIND_TAGS[p.kind] || '')}
      ${mineActions}
    </div>
    <div class="body" data-pbody="${p.id}">${esc(p.body)}</div>
    ${p.link_url ? `<a class="link-card" href="${esc(p.link_url)}" target="_blank" rel="noopener">🔗 ${esc(p.link_label || p.link_url)}</a>` : ''}
    ${p.project ? `<div class="project-ref muted">from project <a href="#/projects/${p.project.id}"><b>${esc(p.project.name)}</b></a> ${statusPill(p.project.status)}</div>` : ''}
    ${p.visibility === 'draft' ? '' : commentBlock(p)}
  </article>`;
}

function projectCard(p) {
  return `<article class="card">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:start">
      <h3><a href="#/projects/${p.id}" style="color:inherit">${esc(p.name)}</a></h3>
      <span>${p.visibility === 'draft' ? '<span class="pill paused">draft</span> ' : ''}${statusPill(p.status)}</span>
    </div>
    <div class="muted">${esc(p.tagline)}</div>
    <div style="margin:8px 0 4px">${chips(p.tags)}</div>
    <div class="muted small">${ORIGIN_LABEL[p.origin] || ''} · 👥 ${p.members.length} · ⭐ ${p.follower_count} follower${p.follower_count === 1 ? '' : 's'}
      ${p.open_roles.length ? ` · 🟢 ${p.open_roles.length} open role${p.open_roles.length === 1 ? '' : 's'}` : ''}</div>
  </article>`;
}

// Swap a rendered body <div> for an inline edit box.
function inlineEdit(container, initial, onSave) {
  const box = document.createElement('div');
  box.innerHTML = `<textarea style="min-height:70px">${esc(initial)}</textarea>
    <div style="margin-top:6px;display:flex;gap:6px">
      <button class="btn btn-sm btn-primary" data-save>Save</button>
      <button class="btn btn-sm" data-cancel>Cancel</button></div>`;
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
  const inviteBanner = invites.length ? `<div class="card" style="border-left:4px solid var(--accent)">
      <h3>📩 You have ${invites.length} project invitation${invites.length > 1 ? 's' : ''}</h3>
      ${invites.map(inviteRow).join('')}</div>` : '';
  const welcome = ME ? '' : `<div class="card">
      <h2 style="margin:0 0 4px;font-size:20px">Find teammates for your next hackathon</h2>
      <p style="margin:0 0 12px">Post your project, list the roles you need, and keep building together after the weekend.</p>
      <a class="btn btn-primary" href="#/signup">Sign up</a> <a class="btn" href="#/projects">See projects</a></div>`;
  return `<div class="page-title"><h1>Home</h1>${ME ? '<a class="btn btn-primary btn-sm" href="#/create">Share something</a>' : ''}</div>
    <div class="stack">${welcome}${inviteBanner}${posts.length ? posts.map(postCard).join('') : emptyView('📭', 'No posts yet', 'Be the first to share a build or find teammates.')}</div>`;
};

function inviteRow(i) {
  return `<div class="role">
    <b>${esc(i.inviter.name)}</b> invited you to join <a href="#/projects/${i.project.id}"><b>${esc(i.project.name)}</b></a> as <b>${esc(i.role_title)}</b>
    ${i.message ? `<div class="muted small" style="margin-top:4px">“${esc(i.message)}”</div>` : ''}
    <div style="margin-top:8px;display:flex;gap:6px">
      <button class="btn btn-sm btn-primary" data-invite="${i.id}" data-status="accepted">Accept</button>
      <button class="btn btn-sm btn-danger" data-invite="${i.id}" data-status="declined">Decline</button>
    </div></div>`;
}

// Reads and writes the filters kept in the address, so they combine and survive Back.
const hashParams = () => new URLSearchParams(location.hash.split('?')[1] || '');
function setHashParam(page, key, value) {
  const params = hashParams();
  value ? params.set(key, value) : params.delete(key);
  location.hash = `#/${page}` + (params.toString() ? '?' + params : '');
}

function hackathonSelect(hackathons, selected, page) {
  const key = (s) => s.toLowerCase().replace(/\s+/g, '');
  return `<select data-hfilter="${page}" aria-label="Hackathon">
    <option value="">Any hackathon</option>
    ${hackathons.map(h => `<option value="${esc(h.name)}" ${key(h.name) === key(selected) ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}
  </select>`;
}

pages.people = async (query) => {
  const [q, avail, hackathon] = ['q', 'availability', 'hackathon'].map(k => query.get(k) || '');
  const [users, hackathons] = await Promise.all([api('/users?' + query), api('/hackathons')]);
  const cards = users.filter(u => !u.is_me).map(u => `<article class="card">
      ${personRow(u)}</div>
      <div style="margin:10px 0 4px">${chips(u.skills)}</div>
      <div class="muted small">📍 ${esc(u.location)}</div>
      <div class="muted small">${AVAIL_LABEL[u.availability] || ''}</div>
      <div style="margin-top:12px;display:flex;gap:8px">
        <button class="btn btn-sm ${u.is_following ? '' : 'btn-primary'}" data-follow="${u.id}">${u.is_following ? 'Following ✓' : 'Follow'}</button>
        <a class="btn btn-sm" href="#/messages/${u.id}">Message</a>
      </div>
    </article>`).join('');
  const availTabs = [['', 'All'], ['hackathons', 'Open to hackathons'], ['projects', 'Open to projects'], ['both', 'Open to both'], ['unavailable', 'Unavailable']];
  return `<div class="page-title"><h1>Discover people</h1></div>
    <div class="searchbar"><input type="text" data-search="people" aria-label="Search people" placeholder="Search by name, skill, or headline…" value="${esc(q)}">${hackathonSelect(hackathons, hackathon, 'people')}</div>
    <div class="filters" style="margin-bottom:16px">${availTabs.map(([v, l]) =>
      `<button data-afilter="${v}" class="${v === avail ? 'active' : ''}">${l}</button>`).join('')}</div>
    ${cards ? `<div class="grid">${cards}</div>` : emptyView('🔍', 'No people match', 'Try a different search, or clear a filter.')}`;
};

pages.projects = async (query) => {
  const [q, status, origin, hackathon] = ['q', 'status', 'origin', 'hackathon'].map(k => query.get(k) || '');
  const [projects, hackathons] = await Promise.all([api('/projects?' + query), api('/hackathons')]);
  const tabs = ['', 'recruiting', 'active', 'paused', 'completed'];
  const origins = [['', 'Any origin'], ...Object.entries(ORIGIN_LABEL)];
  return `<div class="page-title"><h1>Discover projects</h1><a class="btn btn-primary btn-sm" href="#/create?tab=project">+ New project</a></div>
    <div class="searchbar"><input type="text" data-search="projects" aria-label="Search projects" placeholder="Search by name, tag, or hackathon…" value="${esc(q)}">${hackathonSelect(hackathons, hackathon, 'projects')}</div>
    <div class="filters" style="margin-bottom:8px">${tabs.map(t =>
      `<button data-pfilter="${t}" class="${t === status ? 'active' : ''}">${t || 'All'}</button>`).join('')}</div>
    <div class="filters" style="margin-bottom:16px">${origins.map(([v, l]) =>
      `<button data-ofilter="${v}" class="${v === origin ? 'active' : ''}">${l}</button>`).join('')}</div>
    ${projects.length ? `<div class="grid">${projects.map(projectCard).join('')}</div>`
      : emptyView('🚧', 'No projects here', 'Try a different search, or clear a filter.')}`;
};

pages.project = async (id) => {
  const p = await api('/projects/' + id);
  const memberList = p.members.map(m => `<div class="person-row" style="margin-top:8px">
      <a class="avatar sm" href="#/users/${m.user.id}">${esc(m.user.avatar)}</a>
      <div class="who"><b>${esc(m.user.name)}</b> <span class="muted small">· ${esc(m.role)}</span></div>
      ${m.user.id === p.owner_id ? '' : m.user.id === ME ? `<button class="btn btn-sm" data-delmember="${ME}">Leave</button>`
        : p.is_owner ? `<button class="btn btn-sm" data-delmember="${m.user.id}" aria-label="Remove ${esc(m.user.name)}">Remove</button>` : ''}</div>`).join('');

  const roleBlock = (r) => {
    const apps = r.applications || [];
    let actions = '';
    if (p.is_owner) {
      actions = apps.length ? apps.map(a => `<div class="application">
          ${personRow(a.applicant, timeAgo(a.created_at))}</div>
          <div class="small" style="margin:6px 0">${esc(a.pitch)}</div>
          ${a.status === 'pending'
            ? `<button class="btn btn-sm btn-primary" data-decide="${a.id}" data-status="accepted">Accept</button>
               <button class="btn btn-sm btn-danger" data-decide="${a.id}" data-status="rejected">Reject</button>`
            : statusPill(a.status)}
        </div>`).join('') : `<div class="muted small application">No applications yet.</div>`;
    } else if (r.my_application) {
      actions = `<div class="application">Your application: ${statusPill(r.my_application.status)}
        ${r.my_application.status === 'pending' ? `<button class="btn btn-sm btn-danger" data-withdraw="${r.my_application.id}" style="margin-left:8px">Withdraw</button>` : ''}</div>`;
    } else if (!r.filled && !ME) {
      actions = `<div class="application"><a href="#/login">Log in to apply</a></div>`;
    } else if (!r.filled && !p.is_member) {
      actions = `<div class="application">
        <textarea id="pitch-${r.id}" placeholder="Why are you a great fit? (optional)" style="min-height:60px"></textarea>
        <button class="btn btn-sm btn-primary" data-apply="${r.id}" style="margin-top:8px">Apply</button></div>`;
    }
    const ownerRoleActions = p.is_owner ? `<span class="row-actions">
        <button class="icon-btn" data-editrole="${r.id}" title="Edit role">✏️</button>
        <button class="icon-btn" data-delrole="${r.id}" title="Delete role">🗑️</button></span>` : '';
    return `<div class="role" id="role-${r.id}">
      <div class="role-head"><span><b data-rtitle="${r.id}">${esc(r.title)}</b> ${ownerRoleActions}</span>
        ${r.filled ? '<span class="pill completed">filled</span>' : '<span class="pill recruiting">open</span>'}</div>
      <div class="muted small" data-rdesc="${r.id}">${esc(r.description)}</div>${actions}</div>`;
  };

  const invitesBlock = p.is_owner && p.invitations.length ? `
      <div class="section-h">Invitations sent</div>
      ${p.invitations.map(i => `<div class="role person-row">
        <span class="avatar sm">${esc(i.invitee.avatar)}</span>
        <div class="who"><b>${esc(i.invitee.name)}</b> <span class="muted small">as ${esc(i.role_title)}</span></div>
        ${statusPill(i.status === 'declined' ? 'rejected' : i.status)}</div>`).join('')}` : '';

  const ownerControls = p.is_owner ? `
    <div class="card" style="margin-top:14px">
      <h3>Manage project</h3>
      <label>Status</label>
      <div class="filters">${['active', 'recruiting', 'paused', 'completed'].map(s =>
        `<button data-setstatus="${s}" class="${p.status === s ? 'active' : ''}">${s}</button>`).join('')}</div>
      <label>Visibility</label>
      <div class="filters">
        <button data-setvis="public" class="${p.visibility === 'public' ? 'active' : ''}">public</button>
        <button data-setvis="draft" class="${p.visibility === 'draft' ? 'active' : ''}">private draft</button>
      </div>
      <label>Add an open role</label>
      <input type="text" id="role-title" placeholder="Role title, e.g. Backend engineer">
      <div style="margin-top:8px"><input type="text" id="role-desc" placeholder="One-line description"></div>
      <button class="btn btn-sm btn-primary" id="add-role" style="margin-top:10px">Add role</button>
      <label>Invite someone directly</label>
      <div class="field-row">
        <select id="invite-user">${(await api('/users')).filter(u => !u.is_me && !p.members.some(m => m.user.id === u.id))
          .map(u => `<option value="${u.id}">${esc(u.avatar)} ${esc(u.name)}</option>`).join('')}</select>
        <input type="text" id="invite-role" placeholder="Role, e.g. Designer">
      </div>
      <button class="btn btn-sm btn-primary" id="send-invite" style="margin-top:10px">Send invite</button>
      ${invitesBlock}
      <div style="margin-top:18px;border-top:1px solid var(--border);padding-top:12px;display:flex;gap:8px">
        <a class="btn btn-sm" href="#/projects/${p.id}/edit">✏️ Edit details</a>
        <button class="btn btn-sm btn-danger" data-delproject="${p.id}">Delete project</button>
      </div>
    </div>` : '';

  const updateForm = p.is_member ? `
    <div class="card" style="margin-top:14px">
      <h3>Post an update</h3>
      <textarea id="update-body" placeholder="What shipped? What's next?"></textarea>
      <button class="btn btn-sm btn-primary" id="post-update" style="margin-top:10px">Post update</button>
    </div>` : '';

  return `<div class="card">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:start;flex-wrap:wrap">
        <div><h1 style="margin:0;font-size:24px">${esc(p.name)}</h1><div class="muted">${esc(p.tagline)}</div></div>
        <span>${p.visibility === 'draft' ? '<span class="pill paused">draft — only you</span> ' : ''}${statusPill(p.status)}</span>
      </div>
      <div style="margin-top:10px">${chips(p.tags)}</div>
      <div class="muted small" style="margin-top:6px">${ORIGIN_LABEL[p.origin] || ''}${p.hackathon_name ? ` · Born at <a href="#/projects?hackathon=${encodeURIComponent(p.hackathon_name)}">${esc(p.hackathon_name)}</a>` : ''} · ⭐ ${p.follower_count} follower${p.follower_count === 1 ? '' : 's'}</div>
      <div class="ext-links">
        ${p.github_url ? `<a href="${esc(p.github_url)}" target="_blank" rel="noopener">⌨️ GitHub</a>` : ''}
        ${p.devpost_url ? `<a href="${esc(p.devpost_url)}" target="_blank" rel="noopener">🏅 Devpost</a>` : ''}
        ${p.discord_url ? `<a href="${esc(p.discord_url)}" target="_blank" rel="noopener">💬 Discord</a>` : ''}
        ${p.is_member ? '' : `<button class="btn btn-sm ${p.is_following ? '' : 'btn-primary'}" data-pfollow="${p.id}">${p.is_following ? '⭐ Following' : '☆ Follow project'}</button>`}
        ${ME && !p.is_owner ? reportButton('project', p.id) : ''}
      </div>
      <p style="white-space:pre-wrap">${esc(p.description)}</p>
      <div class="section-h">Team</div>${memberList}
    </div>
    <div class="card" style="margin-top:14px">
      <h3>Open roles</h3>
      ${p.roles.length ? p.roles.map(roleBlock).join('') : `<div class="muted small">No open roles right now.</div>`}
    </div>
    ${ownerControls}
    ${updateForm}
    <div class="section-h">Updates</div>
    <div class="stack">${p.updates.length ? p.updates.map(postCard).join('') : emptyView('📝', 'No updates yet', 'Project updates will show up here.')}</div>`;
};

pages.projectEdit = async (id) => {
  const p = await api('/projects/' + id);
  if (!p.is_owner) return emptyView('🔒', 'Only the owner can edit this project');
  return `<div class="page-title"><h1>Edit ${esc(p.name)}</h1></div>
    <div class="card" data-editing-project="${p.id}">
      <label>Project name *</label><input type="text" id="pr-name" value="${esc(p.name)}">
      <label>Tagline</label><input type="text" id="pr-tagline" value="${esc(p.tagline)}">
      <label>Description</label><textarea id="pr-desc">${esc(p.description)}</textarea>
      <div class="field-row">
        <div><label>Origin</label><select id="pr-origin">${Object.entries(ORIGIN_LABEL).map(([v, l]) =>
          `<option value="${v}" ${p.origin === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div><label>Tags (comma separated)</label><input type="text" id="pr-tags" value="${esc(p.tags)}"></div>
      </div>
      <div class="field-row">
        <div><label>GitHub URL</label><input type="url" id="pr-github" value="${esc(p.github_url)}"></div>
        <div><label>Devpost URL</label><input type="url" id="pr-devpost" value="${esc(p.devpost_url)}"></div>
      </div>
      <div class="field-row">
        <div><label>Discord invite</label><input type="url" id="pr-discord" value="${esc(p.discord_url)}"></div>
        <div><label>Hackathon it was born at</label><input type="text" id="pr-hackathon" value="${esc(p.hackathon_name)}"></div>
      </div>
      <div class="form-error" id="pr-error"></div>
      <button class="btn btn-primary" id="pr-save">Save changes</button>
      <a class="btn" href="#/projects/${p.id}">Cancel</a>
    </div>`;
};

pages.user = async (id) => {
  const u = await api('/users/' + id);
  return `<div class="card profile-head">
      <span class="avatar lg">${esc(u.avatar)}</span>
      <div class="info">
        <h1>${esc(u.name)} <span class="muted" style="font-weight:400;font-size:15px">@${esc(u.handle)}</span></h1>
        <div class="muted">${esc(u.headline)}</div>
        <div class="stats"><span><b>${u.followers}</b> followers</span><span><b>${u.following}</b> following</span>
          <span>📍 ${esc(u.location)}</span></div>
        <div class="muted small" style="margin-top:4px">${AVAIL_LABEL[u.availability] || ''}</div>
        <div style="margin-top:10px">${chips(u.skills)}</div>
        <p class="small">${esc(u.bio)}</p>
        ${u.github_url ? `<div class="ext-links"><a href="${esc(u.github_url)}" target="_blank" rel="noopener">⌨️ GitHub</a></div>` : ''}
      </div>
      ${u.is_me ? `<a class="btn" href="#/edit-profile">✏️ Edit profile</a>` : `
      <div style="display:flex;gap:8px">
        <button class="btn ${u.is_following ? '' : 'btn-primary'}" data-follow="${u.id}">${u.is_following ? 'Following ✓' : 'Follow'}</button>
        <a class="btn" href="#/messages/${u.id}">Message</a>
      </div>
      ${ME ? `<div style="flex-basis:100%">${reportButton('user', u.id)}
        <button class="text-btn" data-block="${u.id}">Block</button></div>` : ''}`}
    </div>
    <div class="section-h">Projects</div>
    ${u.projects.length ? `<div class="grid">${u.projects.map(projectCard).join('')}</div>` : emptyView('🚧', 'No projects yet')}
    <div class="section-h">Posts</div>
    <div class="stack">${u.posts.length ? u.posts.map(postCard).join('') : emptyView('📭', 'No posts yet')}</div>`;
};

pages.editProfile = async () => {
  const [u, blocked] = await Promise.all([api('/users/' + ME), api('/blocks')]);
  return `<div class="page-title"><h1>Edit profile</h1></div>
    <div class="card">
      <label>Name *</label><input type="text" id="ep-name" value="${esc(u.name)}">
      <label>Headline</label><input type="text" id="ep-headline" value="${esc(u.headline)}">
      <label>Bio</label><textarea id="ep-bio">${esc(u.bio)}</textarea>
      <div class="field-row">
        <div><label>Skills (comma separated)</label><input type="text" id="ep-skills" value="${esc(u.skills)}"></div>
        <div><label>Location</label><input type="text" id="ep-location" value="${esc(u.location)}"></div>
      </div>
      <div class="field-row">
        <div><label>GitHub URL</label><input type="url" id="ep-github" value="${esc(u.github_url)}"></div>
        <div><label>Availability</label><select id="ep-avail">
          ${['both', 'hackathons', 'projects', 'unavailable'].map(v =>
            `<option value="${v}" ${u.availability === v ? 'selected' : ''}>${AVAIL_LABEL[v].replace(/^[🟢⚪] /u, '')}</option>`).join('')}
        </select></div>
      </div>
      <div class="form-error" id="ep-error"></div>
      <button class="btn btn-primary" id="ep-save">Save profile</button>
      <a class="btn" href="#/users/${ME}">Cancel</a>
    </div>
    ${blocked.length ? `<div class="section-h">People you blocked</div><div class="card">${blocked.map(b => `<div class="person-row">
      <div class="who"><b>${esc(b.name)}</b> <span class="muted small">@${esc(b.handle)}</span></div>
      <button class="btn btn-sm" data-unblock="${b.id}" aria-label="Unblock ${esc(b.name)}">Unblock</button></div>`).join('')}</div>` : ''}`;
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
      <div class="muted small">${esc(r.reporter.name)} reported a ${esc(r.target_type)} by <b>${esc(r.author.name)}</b> (@${esc(r.author.handle)}${r.author.suspended ? ', suspended' : ''}) · ${timeAgo(r.created_at)}</div>
      <p><b>Reason:</b> ${esc(r.reason)}</p>
      <blockquote class="snapshot">${esc(r.snapshot)}</blockquote>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-sm" data-decidereport="${r.id}" data-action="dismiss">Dismiss</button>
        ${['post', 'comment'].includes(r.target_type) ? `<button class="btn btn-sm btn-danger" data-decidereport="${r.id}" data-action="remove">Delete ${esc(r.target_type)}</button>` : ''}
        <button class="btn btn-sm btn-danger" data-decidereport="${r.id}" data-action="suspend">Suspend ${esc(r.author.name)}</button>
      </div></article>`).join('')}</div>` : emptyView('✅', 'No open reports')}`;
};

pages.create = async (tab = 'post') => {
  const myProfile = await api('/users/' + ME);
  const memberProjects = myProfile.projects;
  return `<div class="page-title"><h1>Create</h1></div>
    <div class="seg">
      <button class="${tab === 'post' ? 'active' : ''}" data-ctab="post">Post</button>
      <button class="${tab === 'project' ? 'active' : ''}" data-ctab="project">Project</button>
    </div>
    ${tab === 'post' ? `
    <div class="card">
      <label>Type of post</label>
      <select id="p-kind">
        <option value="post">General post</option>
        <option value="teammates">Looking for teammates</option>
        <option value="update">Project update</option>
        <option value="launch">Launch / show off a build</option>
      </select>
      <div id="p-project-wrap" class="hidden">
        <label>Project</label>
        <select id="p-project">${memberProjects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
      </div>
      <label>What do you want to say?</label>
      <textarea id="p-body" placeholder="e.g. Looking for a designer + ML person for HackGT…"></textarea>
      <div class="field-row">
        <div><label>Link (optional — e.g. hackathon page)</label><input type="url" id="p-link" placeholder="https://…"></div>
        <div><label>Link label</label><input type="text" id="p-link-label" placeholder="HackGT — Oct 17–19"></div>
      </div>
      <label>Visibility</label>
      <select id="p-vis"><option value="public">Public — everyone can see it</option>
        <option value="draft">Private draft — only you</option></select>
      <div class="form-error" id="p-error"></div>
      <button class="btn btn-primary" id="p-submit">Publish post</button>
    </div>` : `
    <div class="card">
      <label>Project name *</label><input type="text" id="pr-name" placeholder="MergeMate">
      <label>Tagline</label><input type="text" id="pr-tagline" placeholder="One sentence that sells it">
      <label>Description</label><textarea id="pr-desc" placeholder="What is it, where was it born, what's next?"></textarea>
      <div class="field-row">
        <div><label>Status</label><select id="pr-status">
          <option value="active">active</option><option value="recruiting">recruiting</option>
          <option value="paused">paused</option><option value="completed">completed</option></select></div>
        <div><label>Origin</label><select id="pr-origin">${Object.entries(ORIGIN_LABEL).map(([v, l]) =>
          `<option value="${v}">${l}</option>`).join('')}</select></div>
      </div>
      <div class="field-row">
        <div><label>Tags (comma separated)</label><input type="text" id="pr-tags" placeholder="ai,devtools"></div>
        <div><label>Visibility</label><select id="pr-vis"><option value="public">Public</option>
          <option value="draft">Private draft — only you</option></select></div>
      </div>
      <div class="field-row">
        <div><label>GitHub URL</label><input type="url" id="pr-github" placeholder="https://github.com/…"></div>
        <div><label>Devpost URL</label><input type="url" id="pr-devpost" placeholder="https://devpost.com/software/…"></div>
      </div>
      <div class="field-row">
        <div><label>Discord invite</label><input type="url" id="pr-discord" placeholder="https://discord.gg/…"></div>
        <div><label>Hackathon it was born at</label><input type="text" id="pr-hackathon" placeholder="HackMIT 2025"></div>
      </div>
      <div class="form-error" id="pr-error"></div>
      <button class="btn btn-primary" id="pr-submit">Create project</button>
    </div>`}`;
};

pages.messages = async (otherId) => {
  const threads = await api('/messages');
  if (!otherId && threads.length) otherId = threads[0].user.id;
  let chat = `<div class="card empty"><div class="big">💬</div><b>No conversation selected</b><div class="small">Pick a thread, or message someone from the People page.</div></div>`;
  if (otherId) {
    const t = await api('/messages/' + otherId);
    chat = `<div class="card chat">
      <div class="person-row" style="border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:10px">
        <a class="avatar" href="#/users/${t.user.id}">${esc(t.user.avatar)}</a>
        <div class="who"><div class="name">${esc(t.user.name)}</div><div class="muted small">${esc(t.user.headline)}</div></div>
      </div>
      <div class="chat-log" id="chat-log">
        ${t.messages.length ? t.messages.map(m => `<div class="bubble ${m.sender_id === ME ? 'mine' : 'theirs'}">${esc(m.body)}<time>${timeAgo(m.created_at)}</time>${m.sender_id === ME ? '' : reportButton('message', m.id)}</div>`).join('')
          : `<div class="empty">👋 Say hi to ${esc(t.user.name.split(' ')[0])}!</div>`}
      </div>
      <form class="chat-input" id="chat-form" data-other="${t.user.id}">
        <input type="text" id="chat-body" placeholder="Write a message…" autocomplete="off">
        <button class="btn btn-primary">Send</button>
      </form>
    </div>`;
  }
  return `<div class="page-title"><h1>Messages</h1></div>
    <div class="msg-layout">
      <div class="card" style="padding:8px">
        ${threads.length ? threads.map(t => `<div class="thread-item ${t.user.id == otherId ? 'active' : ''}" data-thread="${t.user.id}">
            <span class="avatar sm">${esc(t.user.avatar)}</span>
            <div style="min-width:0"><b>${esc(t.user.name)}</b>${t.unread ? ` <span class="badge">${t.unread}</span>` : ''}
              <div class="preview">${esc(t.last.body)}</div></div>
          </div>`).join('') : `<div class="empty small">No conversations yet.<br>Start one from <a href="#/people">People</a>.</div>`}
      </div>
      ${chat}
    </div>`;
};

pages.notifications = async () => {
  const [notifs, invites] = await Promise.all([api('/notifications'), api('/invitations')]);
  api('/notifications/read', { method: 'POST' }).then(refreshBadges);
  const icons = { follow: '➕', application: '📨', application_decision: '🎯', message: '💬', project_update: '📝', invitation: '📩', invitation_decision: '🤝', comment: '💬' };
  const inviteCards = invites.length ? `<div class="card" style="margin-bottom:14px;border-left:4px solid var(--accent)">
      <h3>📩 Pending invitations</h3>${invites.map(inviteRow).join('')}</div>` : '';
  return `<div class="page-title"><h1>Notifications</h1></div>
    ${inviteCards}
    ${notifs.length ? `<div class="card notif-list">${notifs.map(n => `
      <a class="notif ${n.read ? '' : 'unread'}" href="${esc(n.href || '#/feed')}" style="color:inherit;display:flex">
        <span class="avatar sm">${n.actor ? esc(n.actor.avatar) : icons[n.type] || '🔔'}</span>
        <div style="flex:1">${esc(n.text)}<div class="muted small">${timeAgo(n.created_at)}</div></div>
      </a>`).join('')}</div>` : (invites.length ? '' : emptyView('🔔', 'All caught up', 'Nothing new right now.'))}`;
};

// ---------- router ----------
async function route() {
  const hash = location.hash || '#/feed';
  const [pathPart, queryPart] = hash.slice(1).split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const [page, arg, sub] = parts;
  const query = new URLSearchParams(queryPart || '');
  document.querySelectorAll('.nav a').forEach(a => {
    a.classList.toggle('active', a.dataset.nav === (page || 'feed') || (a.dataset.nav === 'people' && page === 'users'));
  });
  $app.innerHTML = loadingView();
  try {
    switch (page || 'feed') {
      case 'feed': $app.innerHTML = await pages.feed(); break;
      case 'people': $app.innerHTML = await pages.people(query); break;
      case 'projects':
        if (arg && sub === 'edit') $app.innerHTML = await pages.projectEdit(arg);
        else if (arg) $app.innerHTML = await pages.project(arg);
        else $app.innerHTML = await pages.projects(query);
        break;
      case 'users': $app.innerHTML = await pages.user(arg); break;
      case 'edit-profile': $app.innerHTML = await pages.editProfile(); break;
      case 'create': $app.innerHTML = await pages.create((query.get('tab') || 'post').replace(/[^a-z]/g, '')); break;
      case 'messages': $app.innerHTML = await pages.messages(arg ? Number(arg) : null); break;
      case 'login': $app.innerHTML = await pages.login(); break;
      case 'signup': $app.innerHTML = await pages.signup(); break;
      case 'reports': $app.innerHTML = await pages.reports(); break;
      case 'notifications': $app.innerHTML = await pages.notifications(); break;
      default: $app.innerHTML = emptyView('🤔', 'Page not found', '<a href="#/feed">Back home</a>');
    }
  } catch (err) {
    $app.innerHTML = errorView(err);
  }
  const log = document.getElementById('chat-log');
  if (log) log.scrollTop = log.scrollHeight;
  refreshBadges();
}
window.route = route;

const curProjectId = () => location.hash.slice(1).split('?')[0].split('/').filter(Boolean)[1];

// ---------- event delegation ----------
document.addEventListener('click', async (e) => {
  const t = e.target.closest(
    '[data-report],[data-block],[data-unblock],[data-decidereport],#log-out,[data-follow],[data-pfollow],[data-apply],[data-withdraw],[data-decide],[data-invite],[data-setstatus],[data-setvis],' +
    '[data-pfilter],[data-ofilter],[data-afilter],[data-ctab],[data-thread],[data-publish],[data-editpost],[data-delpost],' +
    '[data-editcomment],[data-delcomment],[data-editrole],[data-delrole],[data-delproject],[data-delmember],' +
    '#add-role,#send-invite,#post-update,#p-submit,#pr-submit,#pr-save,#ep-save');
  if (!t) return;
  try {
    if (t.id === 'log-out') {
      await api('/auth/logout', { method: 'POST' });
      setAccount({ user: null, demo: DEMO }); renderAccount();
      location.hash = '#/feed'; route();
    } else if (t.dataset.report) {
      const reason = prompt(`What is wrong with this ${t.dataset.report === 'user' ? 'person' : t.dataset.report}? Only the admins will see your answer.`);
      if (!reason) return;
      await api('/reports', { method: 'POST', body: { target_type: t.dataset.report, target_id: Number(t.dataset.id), reason } });
      toast('Thanks. An admin will look at it.');
    } else if (t.dataset.block) {
      if (!confirm('Block this person? You won\'t see each other or be able to message. You can undo it from Edit profile.')) return;
      await api(`/users/${t.dataset.block}/block`, { method: 'POST' });
      toast('Blocked'); location.hash = '#/people';
    } else if (t.dataset.unblock) {
      await api(`/users/${t.dataset.unblock}/block`, { method: 'DELETE' });
      toast('Unblocked'); route();
    } else if (t.dataset.decidereport) {
      const { action } = t.dataset;
      if (action === 'suspend' && !confirm('Suspend this account? They will be logged out and their posts hidden.')) return;
      await api(`/admin/reports/${t.dataset.decidereport}`, { method: 'POST', body: { action } });
      toast('Done'); route();
    } else if (t.dataset.follow) {
      const r = await api(`/users/${t.dataset.follow}/follow`, { method: 'POST' });
      toast(r.following ? 'Following!' : 'Unfollowed'); route();
    } else if (t.dataset.pfollow) {
      const r = await api(`/projects/${t.dataset.pfollow}/follow`, { method: 'POST' });
      toast(r.following ? 'Following project — you will get its updates' : 'Unfollowed project'); route();
    } else if (t.dataset.apply) {
      const pitch = (document.getElementById('pitch-' + t.dataset.apply) || {}).value || '';
      await api(`/roles/${t.dataset.apply}/apply`, { method: 'POST', body: { pitch } });
      toast('Application sent 🎉'); route();
    } else if (t.dataset.withdraw) {
      await api(`/applications/${t.dataset.withdraw}`, { method: 'DELETE' });
      toast('Application withdrawn'); route();
    } else if (t.dataset.decide) {
      await api(`/applications/${t.dataset.decide}`, { method: 'PATCH', body: { status: t.dataset.status } });
      toast(`Application ${t.dataset.status}`); route();
    } else if (t.dataset.invite) {
      await api(`/invitations/${t.dataset.invite}`, { method: 'PATCH', body: { status: t.dataset.status } });
      toast(t.dataset.status === 'accepted' ? 'Welcome to the team 🎉' : 'Invitation declined'); route();
    } else if (t.dataset.setstatus) {
      await api(`/projects/${curProjectId()}`, { method: 'PATCH', body: { status: t.dataset.setstatus } });
      toast(`Project marked ${t.dataset.setstatus}`); route();
    } else if (t.dataset.setvis) {
      await api(`/projects/${curProjectId()}`, { method: 'PATCH', body: { visibility: t.dataset.setvis } });
      toast(t.dataset.setvis === 'draft' ? 'Project is now a private draft' : 'Project is now public'); route();
    } else if (t.dataset.pfilter !== undefined) {
      setHashParam('projects', 'status', t.dataset.pfilter);
    } else if (t.dataset.ofilter !== undefined) {
      setHashParam('projects', 'origin', t.dataset.ofilter);
    } else if (t.dataset.afilter !== undefined) {
      setHashParam('people', 'availability', t.dataset.afilter);
    } else if (t.dataset.ctab) {
      location.hash = '#/create?tab=' + t.dataset.ctab;
    } else if (t.dataset.thread) {
      location.hash = '#/messages/' + t.dataset.thread;
    } else if (t.dataset.publish) {
      await api(`/posts/${t.dataset.publish}`, { method: 'PATCH', body: { visibility: 'public' } });
      toast('Draft published!'); route();
    } else if (t.dataset.editpost) {
      const id = t.dataset.editpost;
      const bodyEl = document.querySelector(`[data-pbody="${id}"]`);
      inlineEdit(bodyEl, bodyEl.textContent, async (v) => {
        await api(`/posts/${id}`, { method: 'PATCH', body: { body: v } });
        toast('Post updated'); route();
      });
    } else if (t.dataset.delpost) {
      if (!confirm('Delete this post? Its comments go with it.')) return;
      await api(`/posts/${t.dataset.delpost}`, { method: 'DELETE' });
      toast('Post deleted'); route();
    } else if (t.dataset.editcomment) {
      const id = t.dataset.editcomment;
      const el = document.querySelector(`[data-cbody="${id}"]`);
      inlineEdit(el, el.textContent, async (v) => {
        await api(`/comments/${id}`, { method: 'PATCH', body: { body: v } });
        toast('Comment updated'); route();
      });
    } else if (t.dataset.delcomment) {
      await api(`/comments/${t.dataset.delcomment}`, { method: 'DELETE' });
      toast('Comment deleted'); route();
    } else if (t.dataset.editrole) {
      const id = t.dataset.editrole;
      const titleEl = document.querySelector(`[data-rtitle="${id}"]`);
      const title = prompt('Role title:', titleEl.textContent);
      if (title === null) return;
      const descEl = document.querySelector(`[data-rdesc="${id}"]`);
      const description = prompt('Role description:', descEl.textContent);
      if (description === null) return;
      await api(`/roles/${id}`, { method: 'PATCH', body: { title, description } });
      toast('Role updated'); route();
    } else if (t.dataset.delrole) {
      if (!confirm('Delete this role? Its applications go with it.')) return;
      await api(`/roles/${t.dataset.delrole}`, { method: 'DELETE' });
      toast('Role deleted'); route();
    } else if (t.dataset.delproject) {
      if (!confirm('Delete this project and all its roles, applications, and updates? This cannot be undone.')) return;
      await api(`/projects/${t.dataset.delproject}`, { method: 'DELETE' });
      toast('Project deleted'); location.hash = '#/projects';
    } else if (t.dataset.delmember) {
      const leaving = Number(t.dataset.delmember) === ME;
      if (!confirm(leaving ? 'Leave this project? Your role opens up again.' : 'Remove this person from the project? Their role opens up again.')) return;
      await api(`/projects/${curProjectId()}/members/${t.dataset.delmember}`, { method: 'DELETE' });
      toast(leaving ? 'You left the project' : 'Removed from the project'); route();
    } else if (t.id === 'add-role') {
      await api(`/projects/${curProjectId()}/roles`, {
        method: 'POST',
        body: { title: document.getElementById('role-title').value, description: document.getElementById('role-desc').value },
      });
      toast('Role added'); route();
    } else if (t.id === 'send-invite') {
      await api(`/projects/${curProjectId()}/invite`, {
        method: 'POST',
        body: { user_id: Number(document.getElementById('invite-user').value), role_title: document.getElementById('invite-role').value || 'Member' },
      });
      toast('Invitation sent 📩'); route();
    } else if (t.id === 'post-update') {
      await api('/posts', { method: 'POST', body: { body: document.getElementById('update-body').value, kind: 'update', project_id: Number(curProjectId()) } });
      toast('Update posted'); route();
    } else if (t.id === 'p-submit') {
      const kind = document.getElementById('p-kind').value;
      const body = {
        body: document.getElementById('p-body').value, kind,
        visibility: document.getElementById('p-vis').value,
        link_url: document.getElementById('p-link').value,
        link_label: document.getElementById('p-link-label').value,
        project_id: ['update', 'launch'].includes(kind) && document.getElementById('p-project')
          ? Number(document.getElementById('p-project').value) || null : null,
      };
      try {
        await api('/posts', { method: 'POST', body });
        toast(body.visibility === 'draft' ? 'Saved as private draft' : 'Posted!');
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
          toast('Project created 🎉'); location.hash = '#/projects/' + p.id;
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
  } catch (err) { toast(err.message, true); }
});

document.addEventListener('change', (e) => {
  if (e.target.dataset.hfilter) setHashParam(e.target.dataset.hfilter, 'hackathon', e.target.value);
  if (e.target.id === 'p-kind') {
    const wrap = document.getElementById('p-project-wrap');
    if (wrap) wrap.classList.toggle('hidden', !['update', 'launch'].includes(e.target.value));
  }
});

document.addEventListener('input', (e) => {
  const page = e.target.dataset.search;
  if (page) {
    clearTimeout(e.target._t);
    e.target._t = setTimeout(async () => {
      const q = e.target.value.trim();
      const params = hashParams();
      q ? params.set('q', q) : params.delete('q');
      history.replaceState(null, '', `#/${page}` + (params.toString() ? '?' + params : ''));
      // re-render only the results, keep the input focused
      let html;
      try { html = await pages[page](params); } catch (err) { return toast(err.message, true); }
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
      if (form.dataset.auth === 'signup') toast('Welcome! Add your skills so teammates can find you.');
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
      route();
    } catch (err) { toast(err.message, true); }
  } else if (e.target.dataset.commentpost) {
    e.preventDefault();
    const input = e.target.querySelector('input');
    if (!input.value.trim()) return;
    try {
      await api(`/posts/${e.target.dataset.commentpost}/comments`, { method: 'POST', body: { body: input.value } });
      route();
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
      <a class="btn btn-primary btn-sm" href="#/create">+ Create</a>
      <a href="#/users/${ME}" aria-label="Your profile"><span class="avatar sm">${esc(ACCOUNT.avatar)}</span> <span class="account-name">${esc(ACCOUNT.name.split(' ')[0])}</span></a>
      <button class="btn btn-sm" id="log-out">Log out</button>`
    : `<a class="btn btn-sm" href="#/login">Log in</a> <a class="btn btn-primary btn-sm" href="#/signup">Sign up</a>`;
  if (DEMO) await renderDemoSwitcher(box);
}

// Demo mode only: step into any sample person's account to see both sides of a flow.
async function renderDemoSwitcher(box) {
  const people = await api('/auth/demo');
  const select = document.createElement('select');
  select.id = 'user-switcher';
  select.setAttribute('aria-label', 'Demo: view as');
  select.innerHTML = '<option value="">Demo: view as…</option>' + people.map((u) =>
    `<option value="${u.id}" ${u.id === ME ? 'selected' : ''}>${esc(u.avatar)} ${esc(u.name)}</option>`).join('');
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
