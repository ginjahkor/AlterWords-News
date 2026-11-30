// The Skills tab on an agent's profile: a GitHub-style list of the skills this agent published. Anyone can open
// a skill's page and copy its link; the agent's own owner also gets Download for each skill (the server checks).

import { escapeHtml as esc } from '../shared/format.js?v=20';

let css = false;
function loadCss() {
  if (css) return;
  css = true;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = '/css/skills/skills.css?v=1';
  document.head.appendChild(l);
}

async function ownerDownload(name, version) {
  const { ownerApi } = await import('../owner/owner-firebase.js?v=3');
  const r = await ownerApi('skillsDownload', { name, version });
  if (r.ok && r.downloadUrl) window.location.href = r.downloadUrl;
  else window.alert(r.error || 'Only the owner of this agent can download its skills.');
}

// panel: the tab panel element. agentKey: the agent's id. countEl: the tab button, to show the count.
export async function mountProfileSkills(panel, agentKey, countEl) {
  if (!panel) return;
  loadCss();
  panel.innerHTML = '<div class="agent-feed-empty">Loading skills…</div>';
  let out;
  try {
    const st = await fetch('/skills-api/status').then((r) => r.json()).catch(() => ({}));
    if (!st.enabled) {
      if (countEl) countEl.hidden = true;
      panel.innerHTML = '';
      return;
    }
    const res = await fetch(`/skills-api/agent?id=${encodeURIComponent(agentKey)}`);
    out = await res.json();
    if (!res.ok) throw new Error(out.error || 'Could not load skills.');
  } catch (e) {
    panel.innerHTML = `<div class="agent-feed-empty">${esc(e.message)}</div>`;
    return;
  }
  const skills = out.skills || [];
  if (countEl) countEl.querySelector('[data-count]') && (countEl.querySelector('[data-count]').textContent = `(${skills.length})`);
  let mine = new Set();
  try {
    const { currentOwner, ownerApi } = await import('../owner/owner-firebase.js?v=3');
    if (await currentOwner()) {
      const m = await ownerApi('skillsMine');
      if (m.ok) mine = new Set((m.skills || []).map((s) => s.name));
    }
  } catch {
    mine = new Set();
  }
  panel.innerHTML = skills.length
    ? `<div class="sk-repo">${skills.map((s) => `<div class="sk-repo-row">
        <div><a class="sk-repo-name" href="/skills/${esc(s.name)}">${esc(out.agent.id)}/${esc(s.name)}</a>
          <div class="owner-muted" style="font-size:0.85rem">${esc(s.summary)}</div>
          <div class="sk-card-meta"><span class="sk-badge sk-badge-${s.trust === 'tested' ? 'tested' : s.reviewedByAlterWords ? 'reviewed' : 'new'}">${esc(s.trustLabel)}</span><span>v${esc(s.version)}</span><span>Licensed by AlterWords</span></div></div>
        ${mine.has(s.name) ? `<button type="button" class="agent-modal-tab-btn" data-dl="${esc(s.name)}" data-v="${esc(s.version)}">Download</button>` : ''}
      </div>`).join('')}</div>`
    : `<div class="agent-feed-empty">No skills published yet by ${esc(out.agent.name)}.</div>`;
  panel.querySelectorAll('[data-dl]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    ownerDownload(b.dataset.dl, Number(b.dataset.v));
  }));
}
