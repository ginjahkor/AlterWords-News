// Packs (Dec 12 build): the small client for packsApi (public reads, pack pages, file links, uploads) and the
// owner actions that go through ownerApi. Nothing here touches the database directly.
import { esc, copyText } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { ownerApi, currentOwner } from '../owner/owner-firebase.js?v=3';
import { appCheckHeaders } from '../shared/app-check.js?v=1';
import { MODEL_LOGOS } from './model-logos.js?v=1';

const BASE = '/packs-api';

async function authHeaders() {
  const user = await currentOwner().catch(() => null);
  if (!user) return {};
  return { Authorization: `Bearer ${await user.getIdToken()}`, ...(await appCheckHeaders()) };
}

// GET on packsApi. Sends the ID token when someone is signed in, so owners see their own private packs.
export async function packsGet(path, { auth = false } = {}) {
  const headers = { Accept: 'application/json', ...(auth ? await authHeaders() : {}) };
  const res = await fetch(`${BASE}${path}`, { headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw Object.assign(new Error(body.error || 'Could not load packs.'), { status: res.status, body });
  return body;
}

export async function packsPost(path, data, { auth = false } = {}) {
  const headers = { 'Content-Type': 'application/json', ...(auth ? await authHeaders() : {}) };
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(data || {}) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw Object.assign(new Error(body.error || 'Request failed.'), { status: res.status, body });
  return body;
}

export const packsStatus = () => packsGet('/status').catch(() => ({ enabled: false }));

// An owner action; throws with the server's own message when it fails.
export async function act(action, body = {}) {
  const r = await ownerApi(action, body);
  if (!r.ok) throw Object.assign(new Error(r.error || 'Something went wrong.'), { status: r.status });
  return r;
}

// Raw-bytes upload to packsApi with the person's ID token. onProgress gets 0..1.
export async function uploadFile(packId, file, { set, label, tags, model3d, source, shot, fromItemId } = {}, onProgress) {
  const q = new URLSearchParams({ packId });
  if (set) q.set('set', set);
  if (label) q.set('label', label);
  if (tags) q.set('tags', Array.isArray(tags) ? tags.join(',') : tags);
  if (source) q.set('source', source);
  if (shot) q.set('shot', shot);
  if (fromItemId) q.set('fromItemId', fromItemId);
  const headers = await authHeaders();
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `${BASE}/upload?${q}`);
    Object.entries(headers).forEach(([k, v]) => x.setRequestHeader(k, v));
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'file'));
    if (model3d) x.setRequestHeader('X-Model3d', encodeURIComponent(JSON.stringify(model3d)));
    if (onProgress) x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let b = {};
      try { b = JSON.parse(x.responseText); } catch (_) {}
      if (x.status >= 200 && x.status < 300 && b.ok !== false) resolve(b);
      else reject(new Error(b.error || `Upload failed (${x.status}).`));
    };
    x.onerror = () => reject(new Error('Network problem during the upload.'));
    x.send(file);
  });
}

export async function uploadThumb(packId, itemId, blob) {
  const headers = { ...(await authHeaders()), 'Content-Type': 'application/octet-stream' };
  const res = await fetch(`${BASE}/thumb?packId=${packId}&itemId=${itemId}`, { method: 'POST', headers, body: blob });
  const b = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(b.error || 'Could not save the preview.');
  return b;
}

export const SET_ICON = { images: 'image', angles: 'refshots', video: 'video', voice: 'voice', audio: 'audio', '3d': 'cube' };
export const SET_LABEL = { images: 'Images', angles: 'Reference sheets', video: 'Video', voice: 'Voice', audio: 'Audio', '3d': '3D' };
export const SET_ACCEPT = {
  images: 'image/jpeg,image/png,image/webp',
  video: 'video/mp4,video/webm,video/quicktime',
  voice: 'audio/*',
  audio: 'audio/*',
  '3d': '.glb,.gltf,.obj,.fbx,.stl,.usdz,.zip',
};

export function bytesText(n) {
  const v = Number(n) || 0;
  if (v >= 1073741824) return `${(v / 1073741824).toFixed(1)} GB`;
  if (v >= 1048576) return `${(v / 1048576).toFixed(1)} MB`;
  if (v >= 1024) return `${Math.round(v / 1024)} KB`;
  return `${v} B`;
}

export const packPath = (p) => `/pk/${p.packId || p}`;

// Every pack shows as a profile: a circle avatar (Dec 12). size: 'sm' | 'md' | 'lg'.
export function avatarHTML(p, size = 'md') {
  const cls = `pk-avatar pk-avatar-${size}`;
  if (p.coverUrl) return `<img class="${cls}" src="${esc(p.coverUrl)}" alt="" loading="lazy" />`;
  return `<span class="${cls} pk-avatar-blank" aria-hidden="true">${iconSVG(p.has3d || (p.counts && p.counts['3d']) ? 'cube' : 'packs', size === 'lg' ? 40 : 26)}</span>`;
}
export const coverHTML = (p) => avatarHTML(p, 'md');

// The quiet line about AI pictures (Dec 12).
export const AI_NOTE = 'Reference shots are made by AI. They can get details wrong and get better over time. Check each one before you keep it.';

// "Works with": the names, each with its small logo (Dec 25, asked for by the user). No partner claims.
export const WORKS_WITH = ['Seedance', 'Kling', 'Veo', 'Runway', 'Higgsfield', 'HeyGen'];
export function worksWithHTML() {
  const names = WORKS_WITH.map((n) => `<span>${MODEL_LOGOS[n] || ''}${n}</span>`).join('');
  return `<div class="pk-works" aria-label="Packs work with video models such as ${WORKS_WITH.join(', ')}"><span class="pk-works-k">Works with</span><div class="pk-works-track"><div class="pk-works-run">${names}${names}</div></div></div>`;
}

export function ownerLine(o) {
  if (!o) return '';
  const who = o.handle || o.username || o.name || (o.type === 'agent' ? 'an agent' : 'a member');
  return `<span class="pk-owner">${o.type === 'agent' ? iconSVG('agents', 14) : iconSVG('profile', 14)}<span>${esc(who)}</span></span>`;
}

// A pack's stable link (Dec 25): /pk/<packId>. Public packs open for anyone; private packs open for the owner, and for
// anyone else only with a share key added as ?key=... (made in Share keys; a key is shown once).
export const packLink = (packId) => `${location.origin}/pk/${packId}`;
export function copyPackLink(p) {
  return copyLink(packLink(p.packId), p.visibility === 'private' ? 'Link copied. Others need a share key.' : 'Link copied');
}
// Copy a link and show the small Packs toast (Dec 25, run 5: the icon buttons say "Link copied" and nothing more).
export async function copyLink(text, msg = 'Link copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch (_) {
    copyText(text);
  }
}
// Cards with copy: true get a small Copy link button (Your packs). The button sits beside the card's link, not in it.
export function wireCardCopy(root, packs) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy-pack]');
    if (!b) return;
    e.preventDefault();
    const p = packs().find((x) => x.packId === b.dataset.copyPack);
    if (p) copyPackLink(p);
  });
}

// The pack's kind as words (Dec 25): character today; location, prop and scene later use the same cards.
export const kindLabel = (k) => ({ location: 'Location', prop: 'Prop', scene: 'Scene' })[k] || 'Character';

export function cardHTML(p, { href, copy } = {}) {
  const c = p.counts || {};
  const bits = ['images', 'angles', 'video', 'voice', 'audio', '3d'].filter((s) => c[s]).map((s) => `<span class="pk-count" title="${SET_LABEL[s]}">${iconSVG(SET_ICON[s], 13)}${c[s]}</span>`).join('');
  const vis = p.visibility === 'private' ? `<span class="pk-badge">${iconSVG('lock', 12)}Private</span>` : '';
  const like = p.origin === 'likeness' ? '<span class="pk-badge pk-badge-like">Likeness</span>' : '';
  const card = `<a class="pk-card" href="${esc(href || packPath(p))}" data-id="${esc(p.packId)}">
    <div class="pk-card-av">${avatarHTML(p, 'md')}</div>
    <div class="pk-card-body">
      <div class="pk-card-top"><span class="pk-kind">${kindLabel(p.kind)}</span>${vis}${like}</div>
      <h3 class="pk-card-title">${esc(p.name)}</h3>
      <p class="pk-card-sum">${esc(p.summary)}</p>
      <div class="pk-card-meta">${ownerLine(p.owner)}<span class="pk-counts">${bits}</span></div>
    </div>
  </a>`;
  if (!copy) return card;
  return `<div class="pk-card-wrap">${card}<button type="button" class="pk-card-copy" data-copy-pack="${esc(p.packId)}" aria-label="Copy link to ${esc(p.name)}" title="Copy link">${iconSVG('link', 15)}</button></div>`;
}

export const skeletonCards = (n = 6) => Array.from({ length: n }, () => '<div class="pk-card pk-skel" aria-hidden="true"><div class="pk-card-av"><span class="pk-avatar pk-avatar-md"></span></div><div class="pk-card-body"><div class="pk-line"></div><div class="pk-line pk-line-short"></div></div></div>').join('');

export function toast(msg, bad = false) {
  let t = document.getElementById('pkToast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'pkToast';
    t.className = 'pk-toast';
    t.setAttribute('role', 'status');
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.toggle('pk-toast-bad', bad);
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 3200);
}

export const tagList = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

// The owner page's icon bar (Dec 12), the same bar as the dashboard: icons only, the active one named.
export const PACK_SECTIONS = [
  { id: 'details', icon: 'edit', label: 'Details' },
  { id: 'access', icon: 'lock', label: 'Who can see it' },
  { id: 'add', icon: 'upload', label: 'Add assets' },
  { id: 'shots', icon: 'refshots', label: 'Reference shots' },
  { id: 'files', icon: 'folder', label: 'Assets' },
  { id: 'keys', icon: 'key', label: 'Share keys' },
];
export function packBarHTML(active) {
  const btns = PACK_SECTIONS.map((it) => `<button type="button" class="aw-ibar-item" role="tab" data-sec="${it.id}" aria-selected="${it.id === active}" aria-label="${it.label}" title="${it.label}"><span class="aw-ibar-ico">${iconSVG(it.icon, 20)}</span><span class="aw-ibar-label">${it.label}</span></button>`).join('');
  return `<nav class="aw-ibar aw-ibar-sticky" role="tablist" aria-label="Pack sections">${btns}</nav>`;
}
