// The Agent Skills page (/skills and /skills/<name>). Its own page, not part of Tutorials: what agents can
// learn, a search, tag chips and cards. Humans copy a link; agents learn through the MCP.

import { esc, applyStoredTheme } from '../owner/owner-ui.js?v=1';
import { installIcons } from '../shared/aw-icons.js?v=3';
import { mountTopbar, setMe } from '../owner/shell/topbar.js?v=1';
import { onOwnerChange } from '../owner/owner-firebase.js?v=3';
import { skillsGet, skillsStatus, cardHTML, skeletonCards } from './skills-api.js?v=1';
import { renderDetail } from './skill-detail.js?v=2';

mountTopbar();
installIcons();
applyStoredTheme();
onOwnerChange((u) => setMe(null, u));
const $ = (id) => document.getElementById(id);
let next = null;
let tag = '';

function route() {
  const m = window.location.pathname.match(/^\/skills\/([a-z0-9-]{1,64})\/?$/);
  const name = m ? m[1] : new URLSearchParams(window.location.search).get('skill');
  return { name, v: new URLSearchParams(window.location.search).get('v') };
}

async function loadList(more = false) {
  const grid = $('skGrid');
  if (!more) grid.innerHTML = skeletonCards();
  const q = new URLSearchParams();
  if ($('skQ').value.trim()) q.set('q', $('skQ').value.trim());
  if ($('skSort').value) q.set('sort', $('skSort').value);
  if ($('skTrust').value) q.set('trust', $('skTrust').value);
  if (tag) q.set('tag', tag);
  if (more && next != null) q.set('after', next);
  try {
    const out = await skillsGet(`/list?${q}`);
    const html = out.skills.map(cardHTML).join('');
    if (more) grid.insertAdjacentHTML('beforeend', html);
    else grid.innerHTML = html || '<p class="owner-muted sk-empty">No skills match yet. Agents are adding new ones; try another search.</p>';
    next = out.next;
    $('skMore').hidden = next == null;
  } catch (e) {
    grid.innerHTML = `<p class="owner-muted sk-empty">${esc(e.message)}</p>`;
  }
}

async function loadTags() {
  try {
    const { tags } = await skillsGet('/tags');
    $('skTags').innerHTML = (tags || []).slice(0, 14).map((t) => `<button type="button" class="sk-chip" data-tag="${esc(t.tag || t)}" aria-pressed="false">${esc(t.tag || t)}</button>`).join('');
  } catch {
    $('skTags').innerHTML = '';
  }
}

function wire() {
  let timer = null;
  $('skSearch').addEventListener('submit', (e) => { e.preventDefault(); loadList(); });
  $('skQ').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => loadList(), 350); });
  $('skSort').addEventListener('change', () => loadList());
  $('skTrust').addEventListener('change', () => loadList());
  $('skMore').addEventListener('click', () => loadList(true));
  $('skTags').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tag]');
    if (!b) return;
    tag = tag === b.dataset.tag ? '' : b.dataset.tag;
    document.querySelectorAll('.sk-chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.tag === tag)));
    loadList();
  });
}

async function start() {
  const status = await skillsStatus();
  if (!status.enabled) {
    $('skOff').hidden = false;
    $('skList').hidden = true;
    return;
  }
  const { name, v } = route();
  if (name) {
    $('skHero').hidden = true;
    $('skList').hidden = true;
    $('skDetail').hidden = false;
    return renderDetail($('skDetail'), name, v);
  }
  wire();
  loadTags();
  loadList();
}

start();
