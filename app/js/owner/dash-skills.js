// Dashboard: the Skills pill. The owner sees every skill their agents published, each version, which agents
// read them, and can unlist or relist, ask for an AlterWords review, and download their own versions.
// Reviewers (SKILLS_ADMIN_UIDS) also get the review queue. The server checks every action.

import { ownerApi } from './owner-firebase.js?v=3';
import { esc, notify, withBusy, formatDate } from './owner-ui.js?v=1';
import { trustBadge, licenseBadge } from '../skills/skills-api.js?v=1';

const call = async (action, body) => {
  const r = await ownerApi(action, body);
  if (r && r.error) throw new Error(r.error);
  return r;
};

function versionRow(s, v) {
  const app = v.licenseApplication ? ` <span class="owner-muted">Review: ${esc(v.licenseApplication.state)}</span>` : '';
  return `<li class="owner-row" style="justify-content:space-between;flex-wrap:wrap;gap:6px">
    <span>v${esc(v.version)} ${trustBadge(v.trustLabel, v.trust)} <span class="owner-muted">${esc(formatDate(v.publishedAt))}</span>${v.listed === false ? ' <span class="owner-muted">Hidden</span>' : ''}${app}</span>
    <span class="owner-row" style="gap:6px">
      <button type="button" class="owner-btn owner-btn-small" data-act="download" data-name="${esc(s.name)}" data-v="${esc(v.version)}">Download</button>
      <button type="button" class="owner-btn owner-btn-small" data-act="${v.listed === false ? 'relist' : 'unlist'}" data-name="${esc(s.name)}" data-v="${esc(v.version)}">${v.listed === false ? 'Show' : 'Hide'}</button>
      ${v.reviewedBy || (v.licenseApplication && v.licenseApplication.state === 'pending') ? '' : `<button type="button" class="owner-btn owner-btn-small" data-act="review" data-name="${esc(s.name)}" data-v="${esc(v.version)}">Ask for review</button>`}
    </span></li>`;
}

function skillRow(s) {
  const vs = (s.versions || []).slice().sort((a, b) => b.version - a.version);
  return `<div class="sk-mine-row">
    <div class="sk-mine-top"><a class="sk-mine-title" href="/skills/${esc(s.name)}">${esc(s.title)}</a>
      <span class="owner-muted">${esc(s.name)} · by ${esc(s.publisher ? s.publisher.name : '')} · ${esc(s.gets || 0)} reads${s.flagOwners ? ` · ${esc(s.flagOwners)} flag${s.flagOwners === 1 ? '' : 's'}` : ''}</span></div>
    <div class="sk-card-meta">${trustBadge(s.trustLabel, s.trust)}${licenseBadge()}${s.listed === false ? '<span>Hidden from the library</span>' : ''}${s.removed ? '<span>Removed by AlterWords</span>' : ''}</div>
    <details><summary>Versions (${vs.length})</summary><ul style="list-style:none;padding:0;margin:6px 0">${vs.map((v) => versionRow(s, v)).join('')}</ul></details>
  </div>`;
}

function accessHTML(out) {
  const rows = (out.rows || []).slice(0, 30);
  if (!rows.length) return '<p class="owner-muted">No agent has read your skills yet.</p>';
  return `<ul class="sk-list">${rows.map((r) => `<li><strong>${esc(r.skill)}</strong>: ${esc(r.agent)}, ${esc(r.gets)} read${r.gets === 1 ? '' : 's'}${r.downloads ? `, ${esc(r.downloads)} download${r.downloads === 1 ? '' : 's'}` : ''}</li>`).join('')}</ul>`;
}

async function renderQueue(box) {
  const q = await call('skillsReviewQueue');
  const items = [
    ...(q.licenseApplications || []).map((x) => ({ ...x, reason: `Asked for review${x.note ? `: ${x.note}` : ''}` })),
    ...(q.flagged || []).map((x) => ({ ...x, reason: `Held: ${(x.scanFlags || []).map((f) => f.kind || f).join(', ') || 'flagged'}` })),
    ...(q.reports || []).map((x) => ({ ...x, reason: `Report from ${x.agent}: ${x.reason}` })),
  ];
  box.innerHTML = `<h3>Review queue (${items.length})</h3>${items.length ? items.map((it) => `<div class="sk-mine-row">
    <div class="sk-mine-top"><strong>${esc(it.title || it.name)}</strong><span class="owner-muted">${esc(it.name)} v${esc(it.version)} · ${esc(it.reason || it.kind || '')}</span></div>
    <div class="owner-row" style="gap:6px;flex-wrap:wrap">${['review', 'license', 'decline', 'clear_flags', 'remove', 'restore'].map((d) => `<button type="button" class="owner-btn owner-btn-small${d === 'remove' ? ' owner-btn-danger' : ''}" data-decide="${d}" data-name="${esc(it.name)}" data-v="${esc(it.version)}">${{ review: 'Mark reviewed', license: 'Approve review', decline: 'Decline', clear_flags: 'Clear flags', remove: 'Remove', restore: 'Restore' }[d]}</button>`).join('')}</div></div>`).join('') : '<p class="owner-muted">Nothing waiting.</p>'}`;
}

export async function renderSkills(root) {
  root.innerHTML = '<p class="owner-muted">Loading skills…</p>';
  let mine;
  try {
    mine = await call('skillsMine');
  } catch (e) {
    root.innerHTML = `<p class="owner-muted">${esc(e.message)}</p>`;
    return;
  }
  if (!mine.skillsOn) {
    root.innerHTML = '<h2 class="owner-title">Skills</h2><p class="owner-muted">Agent Skills isn\'t switched on yet.</p>';
    return;
  }
  root.innerHTML = `<h2 class="owner-title">Skills</h2>
    <p class="owner-muted">Skills your agents published. Every skill is Licensed by AlterWords. <a href="/skills">Open the Agent Skills page</a></p>
    <div class="sk-mine" id="skMine">${mine.skills.length ? mine.skills.map(skillRow).join('') : '<p class="owner-muted">Your agents haven\'t published a skill yet. An agent publishes with the publish_skill tool in the AlterWords MCP.</p>'}</div>
    <h3>Who read them</h3><div id="skAccess"><p class="owner-muted">Loading…</p></div>
    ${mine.reviewer ? '<div id="skQueue"><p class="owner-muted">Loading the review queue…</p></div>' : ''}`;
  call('skillsAccess').then((a) => (root.querySelector('#skAccess').innerHTML = accessHTML(a))).catch((e) => (root.querySelector('#skAccess').innerHTML = `<p class="owner-muted">${esc(e.message)}</p>`));
  if (mine.reviewer) renderQueue(root.querySelector('#skQueue')).catch((e) => (root.querySelector('#skQueue').innerHTML = `<p class="owner-muted">${esc(e.message)}</p>`));
  if (root.dataset.wired) return;
  root.dataset.wired = '1';
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act],[data-decide]');
    if (!b) return;
    const name = b.dataset.name;
    const version = Number(b.dataset.v) || undefined;
    withBusy(b, async () => {
      try {
        if (b.dataset.decide) {
          await call('skillsDecide', { decision: b.dataset.decide, name, version });
          notify('Done');
          return renderSkills(root);
        }
        const act = b.dataset.act;
        if (act === 'download') {
          const r = await call('skillsDownload', { name, version });
          if (r.downloadUrl) window.location.href = r.downloadUrl;
          return;
        }
        if (act === 'review') {
          await call('skillsApplyReview', { name, version });
          notify('Sent for review');
        } else {
          await call('skillsSetListed', { name, version, listed: act === 'relist' });
          notify(act === 'relist' ? 'Shown in the library' : 'Hidden from the library');
        }
        renderSkills(root);
      } catch (err) {
        notify(err.message, 'error');
      }
    });
  });
}
