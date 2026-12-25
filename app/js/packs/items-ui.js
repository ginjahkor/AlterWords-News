// Shared item bits for the pack page and the editor: the item tile, the set tabs and the preview dialog.
import { esc } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { SET_ICON, SET_LABEL, bytesText } from './packs-api.js?v=6';

export const SETS = ['images', 'angles', 'video', 'voice', 'audio', '3d'];

export function setTabs(sets, current) {
  const all = sets.reduce((n, s) => n + s.count, 0);
  return [`<button type="button" class="pk-chip" data-set="" aria-pressed="${!current}">All <span class="pk-chip-n">${all}</span></button>`]
    .concat(sets.map((s) => `<button type="button" class="pk-chip" data-set="${s.set}" aria-pressed="${current === s.set}">${iconSVG(SET_ICON[s.set], 14)}${esc(s.label || SET_LABEL[s.set])} <span class="pk-chip-n">${s.count}</span></button>`))
    .join('');
}

function metaText(it) {
  const bits = [String(it.format || '').toUpperCase()];
  if (it.width && it.height) bits.push(`${it.width}×${it.height}`);
  if (it.durationSec) bits.push(`${Math.round(it.durationSec)}s`);
  if (it.model3d && it.model3d.triangles) bits.push(`${Number(it.model3d.triangles).toLocaleString()} tris`);
  bits.push(bytesText(it.bytes));
  if (it.source === 'generated') bits.push('made');
  if (it.source === 'rendered') bits.push('render');
  return bits.filter(Boolean).join(' · ');
}

export function itemTile(it, { pickable = false, picked = false, tools = '' } = {}) {
  const thumb = it.thumbUrl ? `<img class="pk-thumb" src="${esc(it.thumbUrl)}" alt="" loading="lazy" />` : `<div class="pk-thumb">${iconSVG(SET_ICON[it.set] || 'packs', 34)}</div>`;
  return `<div class="pk-item${picked ? ' picked' : ''}${it.set === 'angles' ? ' pk-item-sheet' : ''}" data-item="${esc(it.itemId)}">
    ${pickable ? `<input type="checkbox" class="pk-pick" aria-label="Pick ${esc(it.label || it.itemId)}" ${picked ? 'checked' : ''} />` : ''}
    <button type="button" class="pk-open" data-open="${esc(it.itemId)}" style="all:unset;cursor:pointer;display:block" aria-label="Open ${esc(it.label || SET_LABEL[it.set])}">${thumb}</button>
    <div class="pk-item-body">
      <span class="pk-item-label">${esc(it.label || it.shot || SET_LABEL[it.set])}</span>
      <span class="pk-item-meta">${esc(metaText(it))}</span>
      ${'' /* Tags are data for agents (get_pack, get_pack_files filters); the page does not show them. */}
      ${tools}
    </div>
  </div>`;
}

const dialog = () => document.getElementById('pkDialog');
export function closeDialog() {
  const d = dialog();
  d.hidden = true;
  const box = document.getElementById('pkDialogBox');
  if (box._cleanup) box._cleanup();
  box._cleanup = null;
  box.innerHTML = '';
}
export function openDialog(html, cleanup) {
  const d = dialog();
  const box = document.getElementById('pkDialogBox');
  box.innerHTML = `<div class="pk-row pk-row-between" style="margin-bottom:10px"><span></span><button type="button" class="pk-icon-btn" data-close aria-label="Close">${iconSVG('close', 16)}</button></div>${html}`;
  box._cleanup = cleanup || null;
  d.hidden = false;
  if (!d._wired) {
    d._wired = true;
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) closeDialog(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !d.hidden) closeDialog(); });
  }
  return box;
}

// Opens one item. getLink(itemId) returns a signed link (60 minutes). 3D opens in the viewer.
export async function previewItem(it, getLink, extra = '') {
  const box = openDialog(`<h3 style="margin:0 0 8px">${esc(it.label || SET_LABEL[it.set])}</h3><p class="pk-hint">${esc(metaText(it))}</p><div id="pkPrev"><div class="pk-spin"></div></div>${it.notes ? `<p class="pk-note">${esc(it.notes)}</p>` : ''}${extra}`);
  const slot = box.querySelector('#pkPrev');
  try {
    const url = await getLink(it.itemId);
    if (it.type === 'image') slot.innerHTML = `<img class="pk-media" src="${esc(url)}" alt="" />`;
    else if (it.type === 'video') slot.innerHTML = `<video class="pk-media" src="${esc(url)}" controls playsinline></video>`;
    else if (it.type === 'audio') slot.innerHTML = `<audio src="${esc(url)}" controls style="width:100%"></audio>`;
    else if (it.type === '3d' && ['glb', 'gltf', 'obj', 'stl', 'fbx'].includes(it.format)) {
      const { mountViewer } = await import('./viewer3d.js?v=2');
      slot.innerHTML = '<div class="pk-viewer" id="pkV"></div>';
      const v = await mountViewer(slot.querySelector('#pkV'), url, it.format);
      box._cleanup = () => v.dispose();
      if (it.model3d) slot.insertAdjacentHTML('beforeend', `<p class="pk-hint">${esc(model3dText(it.model3d))}</p>`);
    } else slot.innerHTML = `<a class="owner-btn" href="${esc(url)}" rel="noopener">${iconSVG('download', 16)} Download</a>`;
    slot.insertAdjacentHTML('beforeend', `<p class="pk-hint"><a href="${esc(url)}" target="_blank" rel="noopener">Open the file</a> (the link lasts 60 minutes)</p>`);
  } catch (e) {
    slot.innerHTML = `<p class="owner-muted">${esc(e.message)}</p>`;
  }
}

export function model3dText(m) {
  const b = [];
  if (m.description) b.push(m.description);
  if (m.triangles) b.push(`${Number(m.triangles).toLocaleString()} triangles`);
  if (m.meshes) b.push(`${m.meshes} meshes`);
  if (m.size) b.push(`size ${['x', 'y', 'z'].map((k) => (m.size[k] == null ? '?' : m.size[k])).join(' \u00d7 ')} ${m.units || ''}`.trim());
  if (m.materials && m.materials.length) b.push(`${m.materials.length} materials`);
  if (m.rigged) b.push('rigged');
  if (m.animations && m.animations.length) b.push(`animations: ${m.animations.join(', ')}`);
  return b.join(' \u00b7 ');
}
