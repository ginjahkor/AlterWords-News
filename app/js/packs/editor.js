// /packs/edit/<id>: the pack editor. Details and identity, public or private, uploads for every set (with labels
// and tags), the file list (label, tags, cover, delete), 3D tools (browser-made reference shots and turntable)
// and reference shots from sheet templates (reviewed on /packs/review/<id>/<sheet>). Dec 12: one section at a
// time under the dashboard-style icon bar; Share keys is its own page with the same bar.
import { esc, withBusy } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { act, uploadFile, uploadThumb, SET_ACCEPT, SET_LABEL, SET_ICON, bytesText, toast, tagList, avatarHTML, AI_NOTE, packBarHTML, PACK_SECTIONS, copyPackLink } from './packs-api.js?v=6';
import { wireIconBar, setActive } from '../shared/ui/icon-bar.js?v=1';
import { itemTile, setTabs, previewItem, openDialog, closeDialog, model3dText } from './items-ui.js?v=5';
import { signInFirst, backLink } from './mine.js?v=4';
import { tplSheet, modelList } from './refshots-ui.js?v=3';

// Pictures per sheet (Dec 25): the server's LIMITS.sourcesMax. Nano Banana 2 takes up to 14; 6 keeps one call small.
const SRC_MAX = 6;

const UPLOAD_SETS = ['images', 'video', 'voice', 'audio', '3d'];

export async function render(ctx) {
  const { view, user, route } = ctx;
  if (!user) return signInFirst(view, location.pathname);
  let data;
  try {
    data = await act('packGet', { packId: route.id });
  } catch (e) {
    view.innerHTML = `${backLink('/packs/mine')}<section class="pk-hero"><h1 class="pk-title">Can't edit this pack</h1><p class="pk-lead">${esc(e.message)}</p><a class="owner-btn" href="/packs/mine">Your packs</a></section>`;
    return;
  }
  const level = data.pack.yourAccess;
  try { const m = sessionStorage.getItem('pkToast'); if (m) { sessionStorage.removeItem('pkToast'); setTimeout(() => toast(m), 300); } } catch (_) {}
  if (!(level === 'manage' || level === 'edit')) { location.replace(`/pk/${route.id}`); return; }
  draw(ctx, data);
}

function identityRows(id) {
  const t = Object.entries(id.traits || {});
  const rows = t.length ? t : [['', '']];
  return rows.map(([k, v]) => `<div class="pk-row pk-trait"><input class="pk-input" style="flex:1 1 120px" placeholder="Trait (eyes)" maxlength="40" value="${esc(k)}" data-tk /><input class="pk-input" style="flex:2 1 180px" placeholder="Value (green, almond-shaped)" maxlength="300" value="${esc(v)}" data-tv /></div>`).join('');
}

function draw(ctx, data) {
  const { view, status } = ctx;
  const { pack } = data;
  let items = data.items;
  let set = '';
  const id = pack.identity || {};
  // #assets and #sheets (Dec 25) open the Assets section; #sheets with the Reference sheets filter. #files still works.
  const hash0 = location.hash.slice(1);
  if (hash0 === 'sheets') set = 'angles';
  const asked = hash0 === 'assets' || hash0 === 'sheets' ? 'files' : hash0;
  const active = PACK_SECTIONS.some((x) => x.id === asked && x.id !== 'keys') ? asked : 'details';
  const canPublic = pack.origin !== 'likeness' && status.public !== false;
  document.title = `Edit ${pack.name} · Packs · AltarWord`;
  view.innerHTML = `
    <a class="pk-back" href="/packs/mine" data-back="/packs/mine">${iconSVG('back', 16)} Back</a>
    <section class="pk-hero pk-hero-row" style="padding-top:4px">
      ${avatarHTML(pack, 'lg')}
      <div style="min-width:0">
        <p class="pk-eyebrow">Your pack · ${pack.visibility === 'public' ? 'Public' : 'Private'}</p>
        <h1 class="pk-title" id="pkTitle">${esc(pack.name)}</h1>
        <div class="pk-row">
          <a class="pk-ibtn" href="/pk/${pack.packId}" aria-label="View pack page" title="View page">${iconSVG('eye', 18)}</a>
          <button type="button" class="pk-ibtn" id="pkCopyLinkEd" aria-label="Copy link to this pack" title="Copy link">${iconSVG('link', 18)}</button>
          <span class="pk-meter">${pack.itemCount} ${pack.itemCount === 1 ? 'asset' : 'assets'} · ${bytesText(pack.bytes)}</span>
        </div>
      </div>
    </section>
    <div class="aw-ibar-dock pk-bar-dock">${packBarHTML(active)}</div>

    <div class="pk-sec" data-sec="access" hidden>
    <section class="pk-panel">
      <h2>${iconSVG('lock', 18)} Who can see it</h2>
      <div class="pk-row" role="group" aria-label="Visibility">
        <button type="button" class="pk-chip" data-vis="private" aria-pressed="${pack.visibility === 'private'}">${iconSVG('lock', 14)} Private</button>
        <button type="button" class="pk-chip" data-vis="public" aria-pressed="${pack.visibility === 'public'}" ${canPublic ? '' : 'disabled'}>Public</button>
      </div>
      <p class="pk-hint">${pack.origin === 'likeness' ? 'Likeness packs stay private for now. Share them with a share key.' : 'Private: only you, your agents (if allowed below) and people with a share key. Public: listed in the gallery with its own link.'}</p>
      <label class="pk-switch" style="margin-top:10px"><input type="checkbox" id="pkAgentsRead" ${pack.agentsCanRead !== false ? 'checked' : ''} ${level(pack) ? '' : 'disabled'} /> My own agents can read this pack</label>
    </section>

    </div>
    <div class="pk-sec" data-sec="details" hidden>
    <form class="pk-panel" id="pkDetails">
      <h2>${iconSVG('packs', 18)} Details and identity</h2>
      <div class="pk-two">
        <div><label class="pk-label" for="pkName">Name</label><input class="pk-input" id="pkName" maxlength="80" value="${esc(pack.name)}" required /></div>
        <div><label class="pk-label" for="pkTags">Tags</label><input class="pk-input" id="pkTags" maxlength="200" value="${esc((pack.tags || []).join(', '))}" placeholder="robot, sci-fi" /></div>
      </div>
      <label class="pk-label" for="pkSum">Short description</label>
      <textarea class="pk-input pk-textarea" id="pkSum" maxlength="400">${esc(pack.summary)}</textarea>
      <label class="pk-label" for="pkDesc">Full description (what a video model should know)</label>
      <textarea class="pk-input pk-textarea" id="pkDesc" maxlength="2000">${esc(id.description || '')}</textarea>
      <div class="pk-two">
        <div><label class="pk-label" for="pkStyle">Style</label><input class="pk-input" id="pkStyle" maxlength="300" value="${esc(id.style || '')}" placeholder="Pixar-like 3D, soft light" /></div>
        <div><label class="pk-label" for="pkVoice">Voice</label><input class="pk-input" id="pkVoice" maxlength="300" value="${esc(id.voice || '')}" placeholder="Warm, low, slow" /></div>
      </div>
      <label class="pk-label" for="pkAvoid">Avoid</label>
      <input class="pk-input" id="pkAvoid" maxlength="300" value="${esc(id.avoid || '')}" placeholder="Never show a helmet visor open" />
      <label class="pk-label">Traits</label>
      <div id="pkTraits" style="display:flex;flex-direction:column;gap:6px">${identityRows(id)}</div>
      <div class="pk-row" style="margin-top:10px"><button type="button" class="pk-icon-btn" id="pkAddTrait">${iconSVG('plus', 14)} Add trait</button></div>
      <div class="pk-row" style="margin-top:14px"><button type="submit" class="owner-btn owner-btn-primary" id="pkSave">Save details</button></div>
    </form>
    </div>
    <div class="pk-sec" data-sec="add" hidden>
    <section class="pk-panel">
      <h2>${iconSVG('upload', 18)} Add assets</h2>
      <p class="pk-hint">Pictures, video, voice, audio and 3D (GLB, glTF, OBJ, FBX, STL, USDZ). Up to 80 photos per pack. The type is checked from the file itself.</p>
      <div class="pk-tabs" id="pkUpSets" role="group" aria-label="Upload to">${UPLOAD_SETS.map((s, n) => `<button type="button" class="pk-chip" data-upset="${s}" aria-pressed="${n === 0}">${iconSVG(SET_ICON[s], 14)}${SET_LABEL[s]}</button>`).join('')}</div>
      <div class="pk-two">
        <div><label class="pk-label" for="pkUpLabel">Label (optional)</label><input class="pk-input" id="pkUpLabel" maxlength="80" placeholder="Front, smiling" /></div>

      </div>
      <label class="pk-drop" id="pkDrop" style="margin-top:12px">${iconSVG('upload', 26)}<span id="pkDropText">Tap to choose, or drop files here</span><input type="file" id="pkFile" multiple hidden accept="${SET_ACCEPT.images}" /></label>
      <ul class="pk-uploads" id="pkUploads"></ul>
    </section>

    </div>
    <div class="pk-sec" data-sec="shots" hidden>
    <section class="pk-panel pk-rs" id="pkGenPanel">
      <div class="pk-rs-head">
        <span class="pk-rs-ico">${iconSVG('refshots', 26)}</span>
        <div><h2>Reference shots</h2>
        <p class="pk-rs-lead">Turn your character's pictures into one reference sheet for video models like Kling, Seedance and Veo. The whole sheet is made as one picture. Nothing is saved until you keep it.</p></div>
      </div>
      <div class="pk-step" id="pkStep1">
        <h3 class="pk-step-h"><span class="pk-step-n">1</span> Pick a sheet style</h3>
        <div class="pk-rs-pick">
          <div class="pk-rs-sel">
            <label class="pk-label" for="pkTplSel">Sheet style</label>
            <select class="pk-input pk-select" id="pkTplSel" disabled><option>Loading…</option></select>
            <label class="pk-label" for="pkProvSel">Image model</label>
            <select class="pk-input pk-select" id="pkProvSel">
              <option value="openrouter">OpenRouter · Nano Banana 2</option>
              <option value="gemini">Google Gemini · Nano Banana 2</option>
            </select>
          </div>
          <div class="pk-rs-prev" id="pkTplPrev" aria-live="polite"></div>
        </div>
        <details class="pk-more" id="pkTplMore"><summary>What's in it</summary><div id="pkTplInfo"></div></details>
      </div>
      <div class="pk-step" id="pkStep2">
        <h3 class="pk-step-h"><span class="pk-step-n">2</span> Add pictures and notes</h3>
        <p class="pk-hint" id="pkSrcHint">Tap ${iconSVG('plus', 13)} in the chat box at the bottom to pick up to ${SRC_MAX} pictures from this pack's assets. Best: a clear face picture first, then a full-body one.</p>
        <details class="pk-more"><summary>More options</summary>
          <div class="pk-two">
            <div><label class="pk-label" for="pkQuality">Quality</label><select class="pk-input pk-select" id="pkQuality"><option value="medium">Standard (1K)</option><option value="high">High (2K)</option></select></div>
            <div id="pkOrderWrap" hidden><label class="pk-label" for="pkOrder">Panel order</label><select class="pk-input pk-select" id="pkOrder"></select></div>
          </div>
        </details>
        <p class="pk-summary" id="pkGenSummary"></p>
        <div class="pk-row" style="margin-top:10px">
          <button type="button" class="owner-btn owner-btn-primary" id="pkStartSheet">${iconSVG('refshots', 16)} Make this sheet</button>
          <span class="pk-meter" id="pkShotCount"></span>
        </div>
        <p class="pk-ai-note">${iconSVG('sparkle', 14)} ${AI_NOTE}</p>
      </div>
      <div class="pk-step" id="pkStep4">
        <h3 class="pk-step-h"><span class="pk-step-n">3</span> Review and keep</h3>
        <div id="pkLatest"></div>
        <p class="pk-hint pk-recent" id="pkRecent" hidden></p>
      </div>
    </section>
    <!-- The chat box floats fixed at the bottom of the Reference shots page (Dec 25), the way the icon bar stays at
         the top. Same box as before, only detached from the page. The picker opens above it. -->
    <div class="pk-dock-b" id="pkDock">
      <div class="pk-dock-in">
        <div class="pk-src-panel" id="pkSrcPanel" hidden>
          <div class="pk-row pk-row-between"><b id="pkSrcPanelH">Pick pictures</b><button type="button" class="owner-btn" id="pkSrcDone">Done</button></div>
          <div class="pk-src-grid" id="pkSrcGrid" role="group" aria-label="Pictures to use (up to ${SRC_MAX})"></div>
        </div>
        <div class="pk-composer" id="pkComposer">
          <div class="pk-chips-row" id="pkSrcChips" aria-live="polite"></div>
          <div class="pk-composer-row">
            <button type="button" class="pk-attach" id="pkAttach" aria-expanded="false" aria-controls="pkSrcPanel" aria-label="Pick pictures from this pack" title="Pick pictures from this pack">${iconSVG('plus', 20)}</button>
            <label class="pk-sr" for="pkNote">Your notes (optional)</label>
            <textarea class="pk-composer-in" id="pkNote" maxlength="500" rows="1" placeholder="Describe a style or add notes (optional)"></textarea>
            <button type="button" class="pk-send" id="pkSend" aria-label="Make this sheet" title="Make this sheet">${iconSVG('send', 18)}</button>
          </div>
        </div>
        <p class="pk-hint pk-note-hint"><span id="pkNoteLeft"></span></p>
      </div>
    </div>
    </div>
    <div class="pk-sec" data-sec="files" hidden>
    <h2 class="pk-h2">${iconSVG('folder', 18)} Assets</h2>
    <div class="pk-tabs" id="pkSets"></div>
    <div class="pk-items" id="pkItems"></div>

    <section class="pk-panel" style="margin-top:26px">
      <h2 class="pk-danger">${iconSVG('trash', 18)} Delete pack</h2>
      <p class="pk-hint">Deletes the pack, every file in it and every share key. This can't be undone.</p>
      <div class="pk-row" style="margin-top:10px"><button type="button" class="owner-btn owner-btn-danger" id="pkDelete" ${pack.yourAccess === 'manage' ? '' : 'disabled'}>Delete this pack</button></div>
    </section>
    </div>`;
  let showSec = null;
  view.querySelector('#pkCopyLinkEd').onclick = () => copyPackLink(pack);
  wireSections();
  dockChatBox(view.querySelector('#pkDock'), view.querySelector('.pk-sec[data-sec="shots"]'));

  const $ = (s) => view.querySelector(s);
  function wireSections() {
    const show = (sec) => {
      view.querySelectorAll('.pk-sec').forEach((x) => { x.hidden = x.dataset.sec !== sec; });
      setActive(view.querySelector('.pk-bar-dock .aw-ibar'), sec, 'sec');
      if (location.hash.slice(1) !== sec) history.replaceState(history.state, '', `#${sec}`);
    };
    wireIconBar(view.querySelector('.pk-bar-dock .aw-ibar'), (sec) => {
      if (sec === 'keys') { location.href = `/packs/keys/${pack.packId}`; return; }
      show(sec);
      window.scrollTo({ top: 0 });
    }, 'sec');
    show(active);
    showSec = show;
  }
  // Opens Assets on one filter (the review page's Keep and the "kept sheets" link land on Reference sheets).
  function goAssets(which) {
    set = which || '';
    drawItems();
    showSec('files');
    window.scrollTo({ top: 0 });
  }
  let sources = []; // the picture ids the user picked, in order: the first is read as the face, the second as the full body
  let upSet = 'images';
  let left = null;
  let providerSet = false;
  // Every picture in the pack can be a reference: uploads first, then kept reference sheets and older angle shots.
  const imgs = () => items.filter((i) => i.type === 'image').sort((x, y) => (x.set === 'images' ? 0 : 1) - (y.set === 'images' ? 0 : 1));
  const roleOf = (id) => { const n = sources.indexOf(id); return n < 0 ? '' : sources.length === 1 ? 'Picked' : n === 0 ? '1 · Face' : n === 1 ? '2 · Body' : String(n + 1); };
  const thumbOf = (it) => (it.thumbUrl ? `<img src="${esc(it.thumbUrl)}" alt="" decoding="async" />` : `<span class="pk-src-ph">${iconSVG('image', 22)}</span>`);
  function drawSources() {
    const grid = $('#pkSrcGrid');
    if (!grid) return;
    const list = imgs();
    sources = sources.filter((id) => list.some((i) => i.itemId === id));
    if (!list.length) {
      grid.innerHTML = `<div class="pk-src-empty">${iconSVG('image', 28)}<p><b>No pictures in this pack yet.</b> Add a photo or drawing of your character in Add assets, then come back here.</p><button type="button" class="owner-btn owner-btn-primary" data-go="add">${iconSVG('upload', 16)} Go to Add assets</button></div>`;
    } else {
      const group = (title, arr) => (arr.length ? `<p class="pk-src-group">${esc(title)} <span>${arr.length}</span></p>` + arr.map((it) => { const on = sources.includes(it.itemId); const full = !on && sources.length >= SRC_MAX; return `<button type="button" class="pk-src${on ? ' on' : ''}${it.set === 'angles' ? ' pk-src-sheet' : ''}" data-src="${esc(it.itemId)}" aria-pressed="${on}" ${full ? 'aria-disabled="true"' : ''} aria-label="${on ? 'Remove' : 'Use'} ${esc(it.label || 'picture')}">
        ${thumbOf(it)}
        <span class="pk-src-tick" aria-hidden="true">${iconSVG('check', 14)}</span>
        ${on ? `<span class="pk-src-role">${esc(roleOf(it.itemId))}</span>` : ''}
        <span class="pk-src-label">${esc(it.label || 'Picture')}</span></button>`; }).join('') : '');
      grid.innerHTML = group('Your pictures', list.filter((i) => i.set === 'images')) + group(SET_LABEL.angles, list.filter((i) => i.set === 'angles')) + group('Other pictures', list.filter((i) => i.set !== 'images' && i.set !== 'angles'));
    }
    $('#pkSrcPanelH').textContent = sources.length ? `${sources.length} of ${SRC_MAX} picked` : `Pick up to ${SRC_MAX} pictures`;
    const chips = $('#pkSrcChips');
    chips.innerHTML = sources.map((id) => { const it = list.find((i) => i.itemId === id); return `<span class="pk-chipimg" title="${esc(it.label || 'Picture')}">${thumbOf(it)}<span class="pk-chipimg-role">${esc(roleOf(id))}</span><button type="button" class="pk-chipimg-x" data-unpick="${esc(id)}" aria-label="Remove ${esc(it.label || 'picture')}">${iconSVG('close', 12)}</button></span>`; }).join('');
    chips.hidden = !sources.length;
    $('#pkComposer').classList.toggle('has-pics', sources.length > 0);
    if (tpls.length) countShots();
  }
  function openPicker(open) {
    $('#pkSrcPanel').hidden = !open;
    $('#pkAttach').setAttribute('aria-expanded', String(open));
    $('#pkAttach').classList.toggle('on', open);
  }

  function drawItems() {
    const counts = ['images', 'angles', 'video', 'voice', 'audio', '3d'].map((s) => ({ set: s, label: SET_LABEL[s], count: items.filter((i) => i.set === s).length }));
    $('#pkSets').innerHTML = setTabs(counts, set);
    const shown = items.filter((i) => !set || i.set === set);
    $('#pkItems').innerHTML = shown.map((it) => itemTile(it, {
      tools: `<div class="pk-item-tools">
        <button type="button" class="pk-icon-btn" data-edit="${it.itemId}" aria-label="Edit label and tags">Edit</button>
        ${it.type === 'image' || it.hasThumb ? `<button type="button" class="pk-icon-btn" data-cover="${it.itemId}" aria-label="Use as cover" ${pack.coverItemId === it.itemId ? 'disabled' : ''}>${pack.coverItemId === it.itemId ? 'Cover' : 'Cover'}</button>` : ''}
        ${it.type === '3d' ? `<button type="button" class="pk-icon-btn" data-3d="${it.itemId}">${iconSVG('cube', 14)} 3D</button>` : ''}
        <button type="button" class="pk-icon-btn pk-danger" data-del="${it.itemId}" aria-label="Delete">${iconSVG('trash', 14)}</button>
      </div>`,
    })).join('') || '<p class="owner-muted pk-empty">No assets here yet. Add pictures, video, voice, audio or 3D in Add assets.</p>';
    drawSources();
  }
  async function reload() {
    const out = await act('packGet', { packId: pack.packId });
    items = out.items;
    Object.assign(pack, out.pack);
    drawItems();
    drawSheets();
  }
  let tpls = [];
  let picked = null;
  async function drawTemplates() {
    const sel = $('#pkTplSel');
    try { const out = await act('packTemplates'); tpls = out.templates || []; if (!picked) picked = out.defaultTemplateId; } catch (e) { $('#pkTplPrev').innerHTML = `<p class="pk-hint pk-danger">${esc(e.message)}</p>`; sel.innerHTML = '<option>Could not load</option>'; return; }
    const grid = (t) => { const g = String(t.grid || ''); return /^\d+x1$/.test(g) ? `${g.split('x')[0]} in a row` : g === 'sections' ? 'sections' : /\+/.test(g) ? g.replace(/\+/g, ' + ') : g; };
    // Short option names (Dec 25): a native dropdown is as wide as its longest option on some phones, and the old
    // "name (layout) · default" names ran to ~490px on a 390px screen. The layout shows in the preview beside it.
    sel.innerHTML = tpls.map((t) => `<option value="${esc(t.id)}" ${picked === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
    sel.disabled = false;
    drawPicked();
  }
  function drawPicked() {
    const t = tpls.find((x) => x.id === picked);
    if (!t) return;
    $('#pkTplPrev').innerHTML = tplSheet(t);
    $('#pkTplInfo').innerHTML = `<p>${esc(t.summary)}</p>
        <p class="pk-tpl-panels"><b>${t.shots} ${t.shots === 1 ? 'panel' : 'panels'} in one picture:</b> ${t.panels.map((q) => esc(q.label)).join(' · ')}</p>
        <p class="pk-tpl-meta">Works with ${modelList(t.suits)}</p>`;
    const opts = t.orderOptions || [];
    $('#pkOrderWrap').hidden = !opts.length;
    $('#pkOrder').innerHTML = `<option value="">As the template sets it</option>${opts.map((o) => `<option value="${esc(o)}">${esc(o.replace(/_/g, ' '))}</option>`).join('')}`;
    countShots();
  }
  function countShots() {
    const t = tpls.find((x) => x.id === picked);
    const pics = sources.map((id) => imgs().find((i) => i.itemId === id)).filter(Boolean);
    $('#pkShotCount').textContent = t ? `Uses 1 of your ${left === null ? '' : `${left} `}free sheets left today` : '';
    const name = (it, n) => `"${it.label || `picture ${n + 1}`}"`;
    const from = pics.length === 1 ? name(pics[0], 0) : pics.length === 2 ? `${name(pics[0], 0)} (face) and ${name(pics[1], 1)} (body)` : pics.length ? `${pics.length} pictures, ${name(pics[0], 0)} as the face and ${name(pics[1], 1)} as the body` : '';
    $('#pkGenSummary').textContent = !imgs().length ? 'Add a picture first.' : !pics.length ? 'Tap + to pick at least one picture.' : !t ? 'Pick a sheet style in step 1.' : `${t.name} from ${from}: one picture with ${t.shots} panels.`;
    const off = !t || !pics.length || (left !== null && left < 1);
    $('#pkStartSheet').disabled = off;
    $('#pkSend').disabled = off;
  }
  $('#pkSrcGrid').addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) { view.querySelector(`.pk-bar-dock .aw-ibar [data-sec="${go.dataset.go}"]`).click(); return; }
    const b = e.target.closest('[data-src]');
    if (!b) return;
    const id = b.dataset.src;
    if (sources.includes(id)) sources = sources.filter((x) => x !== id);
    else if (sources.length >= SRC_MAX) return toast(`Up to ${SRC_MAX} pictures per sheet. Remove one first.`, true);
    else sources = [...sources, id];
    drawSources();
  });
  $('#pkSrcChips').addEventListener('click', (e) => {
    const x = e.target.closest('[data-unpick]');
    if (!x) return;
    sources = sources.filter((id) => id !== x.dataset.unpick);
    drawSources();
  });
  $('#pkRecent').addEventListener('click', (e) => { const a = e.target.closest('[data-assets]'); if (!a) return; e.preventDefault(); goAssets(a.dataset.assets); });
  $('#pkAttach').addEventListener('click', () => openPicker($('#pkSrcPanel').hidden));
  $('#pkSrcDone').addEventListener('click', () => { openPicker(false); $('#pkNote').focus({ preventScroll: true }); });
  $('#pkSend').addEventListener('click', () => $('#pkStartSheet').click());
  $('#pkTplSel').addEventListener('change', (e) => { picked = e.target.value; drawPicked(); });
  $('#pkNote').addEventListener('input', (e) => {
    const n = 500 - e.target.value.length;
    $('#pkNoteLeft').textContent = n < 100 ? `${n} characters left.` : '';
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
  });
  const provider = () => $('#pkProvSel').value || 'openrouter';
  async function drawSheets() {
    let usage = null;
    let sheets = [];
    try { usage = await act('packUsage'); } catch (_) {}
    try { sheets = (await act('packSheets', { packId: pack.packId })).sheets || []; } catch (_) {}
    if (usage) {
      left = usage.left;
      if (usage.provider && !providerSet) { if ([...$('#pkProvSel').options].some((o) => o.value === usage.provider)) $('#pkProvSel').value = usage.provider; providerSet = true; }
      countShots();
    }
    const st = { running: 'Making', done: 'Done', cancelled: 'Cancelled', failed: 'Failed' };
    const row = (s) => {
      const failed = s.shots.filter((x) => x.status === 'failed');
      const ready = s.shots.some((x) => x.status === 'ready');
      const status = failed.length === s.shots.length ? 'Failed' : st[s.status] || s.status;
      return `<li class="pk-key"><span>${iconSVG('refshots', 14)} ${esc(s.templateName || 'Sheet')} · ${esc(status)}${failed.length && failed.length < s.shots.length ? ` · ${failed.length} failed` : ''}</span><a class="owner-btn${ready ? ' owner-btn-primary' : ''}" href="/packs/review/${pack.packId}/${s.sheetId}">${ready ? 'Review and keep' : 'Open'}</a></li>`;
    };
    const [latest, ...older] = sheets;
    let html = '';
    if (!latest) html = '<p class="pk-hint pk-empty-rs">Nothing made yet. Your sheet shows up here to review before anything is saved.</p>';
    else {
      const err = latest.shots.find((x) => x.status === 'failed' && x.error);
      html = `<ul class="pk-keys">${row(latest)}</ul>${err ? `<p class="pk-gen-err" role="alert">${iconSVG('alert', 16)} <span><b>It didn't work.</b> ${esc(err.error)}${err.errorCode ? ` <code>${esc(err.errorCode)}</code>` : ''}</span></p>` : ''}`;
    }
    if (usage) html += `<p class="pk-meter">${esc(`${usage.used} of ${usage.cap} free shots used today`)}${usage.on === false ? ' · reference shots are switched off' : ''}</p>`;
    $('#pkLatest').innerHTML = html;
    const kept = items.filter((i) => i.set === 'angles').length;
    $('#pkRecent').hidden = !kept && !older.length;
    $('#pkRecent').innerHTML = kept ? `${iconSVG('folder', 14)} <a href="#files" data-assets="angles">${kept} kept ${kept === 1 ? 'sheet' : 'sheets'} in Assets › ${esc(SET_LABEL.angles)}</a>` : older.length ? `${older.length} earlier ${older.length === 1 ? 'try' : 'tries'}, none kept.` : '';
    if (usage && usage.on === false) $('#pkStartSheet').title = 'Reference shots are switched off on this site.';
    if (latest && latest.status === 'running') setTimeout(() => { if (document.body.contains($('#pkLatest'))) drawSheets(); }, 6000);
  }
  drawItems();
  drawSheets();
  drawTemplates();

  // Visibility and agents.
  view.querySelectorAll('[data-vis]').forEach((b) => b.addEventListener('click', async () => {
    if (b.getAttribute('aria-pressed') === 'true') return;
    try {
      const out = await act('packVisibility', { packId: pack.packId, visibility: b.dataset.vis });
      pack.visibility = out.pack.visibility;
      view.querySelectorAll('[data-vis]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.vis === pack.visibility)));
      toast(pack.visibility === 'public' ? 'Public. It shows in the gallery.' : 'Private.');
    } catch (e) { toast(e.message, true); }
  }));
  $('#pkAgentsRead').addEventListener('change', async (e) => {
    try { await act('packUpdate', { packId: pack.packId, agentsCanRead: e.target.checked }); toast(e.target.checked ? 'Your agents can read it.' : 'Your agents can no longer read it.'); } catch (err) { e.target.checked = !e.target.checked; toast(err.message, true); }
  });

  // Details.
  $('#pkAddTrait').onclick = () => $('#pkTraits').insertAdjacentHTML('beforeend', identityRows({ traits: { '': '' } }).replace(/value=""/g, 'value=""'));
  const startTraits = Object.keys(id.traits || {});
  $('#pkDetails').addEventListener('submit', (e) => {
    e.preventDefault();
    withBusy($('#pkSave'), async () => {
      const traits = {};
      view.querySelectorAll('.pk-trait').forEach((r) => {
        const k = r.querySelector('[data-tk]').value.trim();
        if (k) traits[k] = r.querySelector('[data-tv]').value.trim();
      });
      startTraits.forEach((k) => { if (!(k in traits)) traits[k] = null; });
      try {
        const out = await act('packUpdate', { packId: pack.packId, name: $('#pkName').value.trim(), summary: $('#pkSum').value.trim(), tags: tagList($('#pkTags').value), identity: { description: $('#pkDesc').value.trim(), style: $('#pkStyle').value.trim(), voice: $('#pkVoice').value.trim(), avoid: $('#pkAvoid').value.trim(), traits } });
        Object.assign(pack, out.pack);
        $('#pkTitle').textContent = pack.name;
        toast('Saved.');
      } catch (err) { toast(err.message, true); }
    });
  });

  // Uploads.
  view.querySelectorAll('[data-upset]').forEach((b) => b.addEventListener('click', () => {
    upSet = b.dataset.upset;
    view.querySelectorAll('[data-upset]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    $('#pkFile').accept = SET_ACCEPT[upSet];
    $('#pkDropText').textContent = `Tap to choose ${SET_LABEL[upSet].toLowerCase()} files, or drop them here`;
  }));
  const drop = $('#pkDrop');
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
  drop.addEventListener('drop', (e) => { e.preventDefault(); sendFiles([...e.dataTransfer.files]); });
  $('#pkFile').addEventListener('change', (e) => { sendFiles([...e.target.files]); e.target.value = ''; });

  async function sendFiles(files) {
    const label = $('#pkUpLabel').value.trim();
    const tags = []; // tags are agent data, set by agents or the server; the page has no tag field
    for (const f of files) {
      const li = document.createElement('li');
      li.innerHTML = `<div style="flex:1;min-width:0"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)} <span class="pk-meter">${bytesText(f.size)}</span></div><div class="pk-progress"><i></i></div></div><span class="pk-meter" data-state>Sending</span>`;
      $('#pkUploads').prepend(li);
      const bar = li.querySelector('i');
      const state = li.querySelector('[data-state]');
      try {
        let model3d;
        let viewer;
        const fmt = f.name.toLowerCase().split('.').pop();
        if (upSet === '3d' && ['glb', 'gltf', 'obj', 'stl', 'fbx'].includes(fmt)) {
          // Read the model in the browser first, so agents get a summary and the pack gets a preview picture.
          state.textContent = 'Reading model';
          const v3 = await import('./viewer3d.js?v=2');
          const host = document.createElement('div');
          host.className = 'pk-viewer';
          host.style.cssText = 'position:fixed;left:-9999px;top:0;width:480px;height:360px';
          document.body.appendChild(host);
          try {
            viewer = await v3.mountViewer(host, await f.arrayBuffer(), fmt, { autoRotate: false });
            model3d = viewer.summary;
          } catch (_) { host.remove(); viewer = null; }
          if (viewer) viewer._host = host;
        }
        const out = await uploadFile(pack.packId, f, { set: upSet, label: files.length > 1 && label ? `${label} ${files.indexOf(f) + 1}` : label, tags, model3d }, (p) => { bar.style.width = `${Math.round(p * 100)}%`; });
        if (viewer) {
          try { await uploadThumb(pack.packId, out.item.itemId, await viewer.thumb()); } catch (_) {}
          viewer.dispose();
          viewer._host.remove();
        }
        bar.style.width = '100%';
        state.textContent = (out.item && out.item.flags && out.item.flags.length) ? `Added · ${out.item.flags.join(', ')}` : 'Added';
      } catch (err) {
        state.textContent = err.message;
        state.classList.add('pk-danger');
      }
    }
    await reload();
  }

  // File list actions.
  view.addEventListener('click', async (e) => {
    const t = e.target;
    const tab = t.closest('[data-set]');
    if (tab && view.querySelector('#pkSets').contains(tab)) { set = tab.dataset.set; return drawItems(); }
    const open = t.closest('[data-open]');
    if (open) {
      const it = items.find((i) => i.itemId === open.dataset.open);
      return previewItem(it, linkFor);
    }
    const ed = t.closest('[data-edit]');
    if (ed) return editItem(items.find((i) => i.itemId === ed.dataset.edit));
    const cov = t.closest('[data-cover]');
    if (cov) {
      try { await act('packUpdate', { packId: pack.packId, coverItemId: cov.dataset.cover }); toast('Cover set.'); return reload(); } catch (err) { return toast(err.message, true); }
    }
    const d3 = t.closest('[data-3d]');
    if (d3) return threeTools(items.find((i) => i.itemId === d3.dataset['3d']));
    const del = t.closest('[data-del]');
    if (del) {
      const it = items.find((i) => i.itemId === del.dataset.del);
      if (!confirm(`Delete "${it.label || SET_LABEL[it.set]}"? Links already given out stop working.`)) return;
      try { await act('packItemDelete', { packId: pack.packId, itemId: it.itemId }); toast('Deleted.'); return reload(); } catch (err) { return toast(err.message, true); }
    }
  });

  async function linkFor(itemId) {
    return (await act('packLinks', { packId: pack.packId, itemIds: [itemId] })).files[0].url;
  }

  function editItem(it) {
    const box = openDialog(`<h3 style="margin:0 0 8px">Edit file</h3>
      <label class="pk-label" for="pkELabel">Label</label><input class="pk-input" id="pkELabel" maxlength="80" value="${esc(it.label)}" />
      <label class="pk-label" for="pkENotes">Notes for agents</label><textarea class="pk-input pk-textarea" id="pkENotes" maxlength="1000">${esc(it.notes)}</textarea>
      ${it.type === '3d' ? `<label class="pk-label" for="pkEDesc">3D summary</label><textarea class="pk-input pk-textarea" id="pkEDesc" maxlength="600" placeholder="What the model shows, scale, rig">${esc((it.model3d && it.model3d.description) || '')}</textarea>${it.model3d ? `<p class="pk-hint">${esc(model3dText(it.model3d))}</p>` : ''}` : ''}
      <div class="pk-row" style="margin-top:14px"><button type="button" class="owner-btn owner-btn-primary" id="pkESave">Save</button></div>`);
    box.querySelector('#pkESave').onclick = (ev) => withBusy(ev.currentTarget, async () => {
      const body = { packId: pack.packId, itemId: it.itemId, label: box.querySelector('#pkELabel').value.trim(), notes: box.querySelector('#pkENotes').value.trim() };
      if (it.type === '3d') body.model3d = { ...(it.model3d || {}), description: box.querySelector('#pkEDesc').value.trim() };
      try { await act('packItemUpdate', body); closeDialog(); toast('Saved.'); await reload(); } catch (err) { toast(err.message, true); }
    });
  }

  // 3D: view, then make reference shots (saved to Reference sheets) and a turntable video (saved to Video) in the browser.
  async function threeTools(it) {
    const box = openDialog(`<h3 style="margin:0 0 8px">${iconSVG('cube', 18)} ${esc(it.label || '3D model')}</h3>
      <div class="pk-viewer" id="pk3v"></div>
      <p class="pk-hint" id="pk3s"></p>
      <div class="pk-row" style="margin-top:10px">
        <button type="button" class="owner-btn owner-btn-primary" id="pk3a" disabled>${iconSVG('refshots', 16)} Make 8 reference shots</button>
        <button type="button" class="owner-btn" id="pk3t" disabled>${iconSVG('video', 16)} Make turntable video</button>
      </div>
      <p class="pk-meter" id="pk3p"></p>
      <div class="pk-renders" id="pk3r"></div>`);
    let v;
    try {
      const { mountViewer } = await import('./viewer3d.js?v=2');
      v = await mountViewer(box.querySelector('#pk3v'), await linkFor(it.itemId), it.format);
    } catch (err) {
      box.querySelector('#pk3s').textContent = err.message;
      return;
    }
    box._cleanup = () => v.dispose();
    box.querySelector('#pk3s').textContent = model3dText(it.model3d || v.summary);
    box.querySelector('#pk3a').disabled = false;
    box.querySelector('#pk3t').disabled = false;
    const prog = box.querySelector('#pk3p');
    box.querySelector('#pk3a').onclick = (ev) => withBusy(ev.currentTarget, async () => {
      const shots = await v.angleShots((shot, blob, n, total) => {
        prog.textContent = `Rendering ${n} of ${total}`;
        box.querySelector('#pk3r').insertAdjacentHTML('beforeend', `<img src="${URL.createObjectURL(blob)}" alt="${esc(shot)}" />`);
      });
      let n = 0;
      for (const s of shots) {
        prog.textContent = `Saving ${++n} of ${shots.length}`;
        const file = new File([s.blob], `${s.shot}.jpg`, { type: 'image/jpeg' });
        await uploadFile(pack.packId, file, { set: 'angles', label: `${it.label || '3D'} · ${s.shot.replace(/_/g, ' ')}`, tags: ['render', 'reference-shot', '3d-render', s.shot.replace(/_/g, '-')], source: 'rendered', shot: s.shot, fromItemId: it.itemId });
      }
      prog.textContent = `Saved ${shots.length} shots to Reference shots.`;
      await reload();
    });
    box.querySelector('#pk3t').onclick = (ev) => withBusy(ev.currentTarget, async () => {
      try {
        const blob = await v.turntable(6, (p) => { prog.textContent = `Recording ${Math.round(p * 100)}%`; });
        box.querySelector('#pk3r').insertAdjacentHTML('beforeend', `<video src="${URL.createObjectURL(blob)}" controls muted playsinline></video>`);
        prog.textContent = 'Saving the turntable';
        const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
        await uploadFile(pack.packId, new File([blob], `turntable.${ext}`, { type: blob.type }), { set: 'video', label: `${it.label || '3D'} · turntable`, tags: ['render', 'turntable'], source: 'rendered', shot: 'turntable', fromItemId: it.itemId });
        prog.textContent = 'Saved the turntable to Video.';
        await reload();
      } catch (err) { prog.textContent = err.message; }
    });
  }

  // Reference shots from the picked templates.
  $('#pkStartSheet').onclick = (ev) => withBusy(ev.currentTarget, async () => {
    if (!sources.length) { openPicker(true); return toast('Tap + and pick at least one picture first.', true); }
    if (!picked) return toast('Pick a sheet style first.', true);
    const body = { packId: pack.packId, templateId: picked, sourceItemIds: sources.slice(0, SRC_MAX), quality: $('#pkQuality').value, provider: provider() };
    if ($('#pkNote').value.trim()) body.note = $('#pkNote').value.trim();
    if ($('#pkOrder').value) body.order = $('#pkOrder').value;
    try {
      const out = await act('packSheetStart', body);
      location.href = `/packs/review/${pack.packId}/${out.sheets[0].sheetId}`;
    } catch (err) { toast(err.message, true); }
  });
  $('#pkDelete').onclick = async () => {
    const typed = prompt(`Type the pack name to delete it: ${pack.name}`);
    if (typed === null) return;
    if (typed.trim() !== pack.name) return toast('The name did not match, so nothing was deleted.', true);
    try { await act('packDelete', { packId: pack.packId }); location.href = '/packs/mine'; } catch (err) { toast(err.message, true); }
  };
}

const level = (pack) => pack.yourAccess === 'manage';

// The floating chat box (Dec 25). It is position: fixed at the bottom, so two things keep it right:
// 1. the Reference shots section gets bottom padding as tall as the box (--pk-dock-h), so nothing hides behind it;
// 2. on phones the keyboard covers the bottom of the layout viewport, so the box moves up by the part the
//    keyboard hides (visualViewport), and sits on top of the keyboard instead of behind it.
function dockChatBox(dock, sec) {
  if (!dock || !sec) return;
  const setH = () => sec.style.setProperty('--pk-dock-h', `${Math.ceil(dock.getBoundingClientRect().height)}px`);
  if ('ResizeObserver' in window) new ResizeObserver(setH).observe(dock);
  setH();
  const vv = window.visualViewport;
  if (!vv) return;
  const kb = () => {
    if (!dock.isConnected) { vv.removeEventListener('resize', kb); vv.removeEventListener('scroll', kb); return; }
    const hidden = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    dock.style.setProperty('--pk-kb', `${hidden}px`);
    dock.classList.toggle('pk-dock-kb', hidden > 40);
  };
  vv.addEventListener('resize', kb);
  vv.addEventListener('scroll', kb);
  kb();
}
