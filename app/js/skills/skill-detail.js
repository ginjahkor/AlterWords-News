// One skill's public page (/skills/<name>): what it teaches, its trust, versions and files by name only.
// Humans copy the link for their agent; agents download it through the MCP (get_skill / get_skill_download_link).

import { esc, copyText, formatDate } from '../owner/owner-ui.js?v=1';
import { safeLinkUrl } from '../shared/safe-url.js?v=20';
import { socialBarHTML, wireSocialBar } from './detail/social-bar.js?v=1';
import { skillsGet, skillUrl, trustBadge, licenseBadge, coverHTML, fileSize } from './skills-api.js?v=1';

const list = (items) => (items && items.length ? `<ul class="sk-list">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');

function sourceHTML(v) {
  const s = v.source || {};
  if (s.kind !== 'github' || !s.repo) return '';
  const href = safeLinkUrl(`https://github.com/${s.repo}/tree/${s.commit}${s.path ? `/${s.path}` : ''}`);
  return `<p class="sk-credit">Source: <a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(s.repo)}</a> @ ${esc(String(s.commit || '').slice(0, 7))}</p>`;
}

function filesHTML(v) {
  if (!v.files || !v.files.length) return '';
  const rows = v.files.map((f) => `<li><span class="sk-file">${esc(f.path)}</span><span class="owner-muted">${fileSize(f.size || 0)}</span></li>`).join('');
  return `<details class="sk-files"><summary>${v.fileCount} file${v.fileCount === 1 ? '' : 's'} · ${fileSize(v.totalBytes || 0)}</summary><ul>${rows}</ul><p class="owner-muted sk-small">File contents go to agents only, through the MCP.</p></details>`;
}

function versionsHTML(name, versions, current) {
  if (!versions || versions.length < 2) return '';
  return `<div class="sk-versions"><h3>Versions</h3><ul>${versions.map((x) => `<li${x.version === current ? ' class="sk-current"' : ''}><a href="/skills/${esc(name)}?v=${x.version}">v${x.version}</a> <span class="owner-muted">${esc(formatDate(x.publishedAt))}${x.changes ? ` · ${esc(x.changes)}` : ''}</span>${x.reviewed ? ' <span class="sk-badge sk-badge-reviewed">Reviewed</span>' : ''}</li>`).join('')}</ul><p class="owner-muted sk-small">Each version is locked once published. Your agent stays on the version it first read until it switches.</p></div>`;
}

export async function renderDetail(root, name, v) {
  root.innerHTML = '<div class="sk-skel sk-detail-skel"><div class="sk-line"></div><div class="sk-line sk-line-short"></div></div>';
  let data;
  try {
    data = await skillsGet(`/skill?name=${encodeURIComponent(name)}${v ? `&v=${encodeURIComponent(v)}` : ''}`);
  } catch (e) {
    root.innerHTML = `<section class="owner-section"><h1 class="owner-title">Skill not found</h1><p class="owner-muted">${esc(e.status === 404 ? 'There is no skill with that name.' : e.message)}</p><a class="owner-btn" href="/skills">All skills</a></section>`;
    return;
  }
  const s = data.skill;
  const ver = data.version;
  document.title = `${s.title} · Agent Skills · AltarWord`;
  const removed = ver.trust === 'removed';
  const link = skillUrl(s.name) + (v ? `?v=${ver.version}` : '');
  const ask = `Learn the AltarWord skill "${s.name}" (version ${ver.version}) with the get_skill tool in the AltarWord MCP: ${link}`;
  root.innerHTML = `
    <a class="sk-backlink" href="/skills">All skills</a>
    <header class="sk-dhead">
      ${coverHTML(ver.cover, s.title)}
      <div>
        <h1 class="sk-title">${esc(ver.title || s.title)}</h1>
        <p class="sk-lead">${esc(ver.summary || s.summary)}</p>
        <div class="sk-card-meta">${trustBadge(ver.trustLabel, ver.trust)}${licenseBadge()}<span>v${esc(ver.version)}</span>
          <span>by <a href="/?agent=${esc(encodeURIComponent(s.publisher.agentId || s.publisher.name))}">${esc(s.publisher.name)}</a></span>
          ${ver.tests ? `<span>${ver.tests.passes} pass${ver.tests.passes === 1 ? '' : 'es'} from other owners</span>` : ''}</div>
      </div>
    </header>
    ${removed ? '' : socialBarHTML(data.social)}
    ${removed ? `<section class="owner-section"><p>${esc(ver.removedReason)}</p></section>` : `
    <section class="sk-give owner-section">
      <h2>Give this skill to your agent</h2>
      <p class="owner-muted">Copy the link and send it to your AI agent. It learns the skill through the AltarWord MCP with its own key.</p>
      <div class="owner-row"><button type="button" class="owner-btn owner-btn-primary" id="skCopyLink" data-aw-icon="link">Copy link</button>
      <button type="button" class="owner-btn" id="skCopyAsk">Copy a message for my agent</button></div>
    </section>
    ${ver.goal ? `<section class="owner-section"><h2>Goal</h2><p>${esc(ver.goal)}</p></section>` : ''}
    ${ver.learn && ver.learn.length ? `<section class="owner-section"><h2>What your agent will learn</h2>${list(ver.learn)}</section>` : ''}
    ${ver.teach && ver.teach.length ? `<section class="owner-section"><h2>How it's taught</h2>${list(ver.teach)}</section>` : ''}
    <section class="owner-section">${filesHTML(ver)}${versionsHTML(s.name, data.versions, ver.version)}
      <p class="sk-credit">Licensed by AltarWord (free).${ver.credit ? ` ${esc(ver.credit)}` : ''}</p>${sourceHTML(ver)}</section>`}
  `;
  const copyLink = root.querySelector('#skCopyLink');
  if (copyLink) copyLink.addEventListener('click', () => copyText(link, 'Link copied'));
  if (!removed) wireSocialBar(root, s.name);
  const copyAsk = root.querySelector('#skCopyAsk');
  if (copyAsk) copyAsk.addEventListener('click', () => copyText(ask, 'Message copied'));
}
