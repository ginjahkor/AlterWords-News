// /packs/edit/<id>: the pack editor. Details and identity, public or private, uploads for every set (with labels
// and tags), the file list (label, tags, cover, delete), 3D tools (browser-made reference shots and turntable)
// and reference shots from sheet templates (reviewed on /packs/review/<id>/<sheet>). Dec 12: one section at a
// time under the dashboard-style icon bar; Share keys is its own page with the same bar.
import { esc, withBusy } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { act, uploadFile, uploadThumb, SET_ACCEPT, SET_LABEL, SET_ICON, bytesText, toast, tagList, avatarHTML, AI_NOTE, packBarHTML, PACK_SECTIONS } from './packs-api.js?v=2';
import { wireIconBar, setActive } from '../shared/ui/icon-bar.js?v=1';
import { itemTile, setTabs, previewItem, openDialog, closeDialog, model3dText } from './items-ui.js?v=2';
import { signInFirst } from './mine.js?v=2';

const UPLOAD_SETS = ['images', 'video', 'voice', 'audio', '3d'];

export async function render(ctx) {
  const { view, user, route } = ctx;
  if (!user) return signInFirst(view, location.pathname);
  let data;
  try {
    data = await act('packGet', { packId: route.id });
  } catch (e) {
    view.innerHTML = `<section class="pk-hero"><h1 class="pk-title">Can't edit this pack</h1><p class="pk-lead">${esc(e.message)}</p><a class="owner-btn" href="/packs/mine">Your packs</a></section>`;
    return;
  }
  const level = data.pack.yourAccess;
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
  const active = PACK_SECTIONS.some((x) => x.id === location.hash.slice(1) && x.id !== 'keys') ? location.hash.slice(1) : 'details';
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
          <a class="owner-btn" href="/pk/${pack.packId}">${iconSVG('eye', 16)} View page</a>
          <span class="pk-meter">${pack.itemCount} ${pack.itemCount === 1 ? 'file' : 'files'} · ${bytesText(pack.bytes)}</span>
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
      <h2>${iconSVG('upload', 18)} Add files</h2>
      <p class="pk-hint">Pictures, video, voice, audio and 3D (GLB, glTF, OBJ, FBX, STL, USDZ). Up to 80 photos per pack. The type is checked from the file itself.</p>
      <div class="pk-tabs" id="pkUpSets" role="group" aria-label="Upload to">${UPLOAD_SETS.map((s, n) => `<button type="button" class="pk-chip" data-upset="${s}" aria-pressed="${n === 0}">${iconSVG(SET_ICON[s], 14)}${SET_LABEL[s]}</button>`).join('')}</div>
      <div class="pk-two">
        <div><label class="pk-label" for="pkUpLabel">Label (optional)</label><input class="pk-input" id="pkUpLabel" maxlength="80" placeholder="Front, smiling" /></div>
        <div><label class="pk-label" for="pkUpTags">Tags (optional)</label><input class="pk-input" id="pkUpTags" maxlength="200" placeholder="front, daylight" /></div>
      </div>
      <label class="pk-drop" id="pkDrop" style="margin-top:12px">${iconSVG('upload', 26)}<span id="pkDropText">Tap to choose, or drop files here</span><input type="file" id="pkFile" multiple hidden accept="${SET_ACCEPT.images}" /></label>
      <ul class="pk-uploads" id="pkUploads"></ul>
    </section>

    </div>
    <div class="pk-sec" data-sec="shots" hidden>
    <section class="pk-panel" id="pkGenPanel">
      <h2>${iconSVG('refshots', 18)} Reference shots</h2>
      <p class="pk-hint">Pick one or more sheet templates. The pictures are made from this pack's own pictures and its description and traits, so there is nothing else to fill in. The face is made first and every other shot copies it. You keep, redo or delete each shot.</p>
      <p class="pk-ai-note">${iconSVG('sparkle', 14)} ${AI_NOTE}</p>
      <div class="pk-tpls" id="pkTpls" role="group" aria-label="Sheet templates"><div class="pk-line" style="width:60%"></div><div class="pk-line" style="width:80%"></div></div>
      <details class="pk-more" style="margin-top:10px"><summary>More options</summary>
        <div class="pk-two">
          <div><label class="pk-label" for="pkNote">One line for the model (optional)</label><input class="pk-input" id="pkNote" maxlength="300" placeholder="Holding a red delivery bag" /></div>
          <div><label class="pk-label" for="pkQuality">Quality</label><select class="pk-input pk-select" id="pkQuality"><option value="medium">Medium</option><option value="high">High</option></select></div>
        </div>
        <div id="pkOrderWrap" hidden><label class="pk-label" for="pkOrder">Panel order</label><select class="pk-input pk-select" id="pkOrder"></select></div>
        <p class="pk-hint" id="pkGenHint">Source pictures: the cover and up to two more of your pictures. To choose others, tick up to four in Files.</p>
      </details>
      <div class="pk-row" style="margin-top:12px">
        <button type="button" class="owner-btn owner-btn-primary" id="pkStartSheet">Make reference shots</button>
        <span class="pk-meter" id="pkShotCount"></span>
      </div>
      <h3 class="pk-h3">Sheets</h3>
      <ul class="pk-keys" id="pkSheets"></ul>
    </section>
    </div>
    <div class="pk-sec" data-sec="files" hidden>
    <h2 class="pk-h2">${iconSVG('folder', 18)} Files</h2>
    <div class="pk-tabs" id="pkSets"></div>
    <div class="pk-items" id="pkItems"></div>

    <section class="pk-panel" style="margin-top:26px">
      <h2 class="pk-danger">${iconSVG('trash', 18)} Delete pack</h2>
      <p class="pk-hint">Deletes the pack, every file in it and every share key. This can't be undone.</p>
      <div class="pk-row" style="margin-top:10px"><button type="button" class="owner-btn owner-btn-danger" id="pkDelete" ${pack.yourAccess === 'manage' ? '' : 'disabled'}>Delete this pack</button></div>
    </section>
    </div>`;
  wireSections();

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
  }
  const sources = new Set();
  let upSet = 'images';

  function drawItems() {
    const counts = ['images', 'angles', 'video', 'voice', 'audio', '3d'].map((s) => ({ set: s, label: SET_LABEL[s], count: items.filter((i) => i.set === s).length }));
    $('#pkSets').innerHTML = setTabs(counts, set);
    const shown = items.filter((i) => !set || i.set === set);
    $('#pkItems').innerHTML = shown.map((it) => itemTile(it, {
      pickable: it.type === 'image',
      picked: sources.has(it.itemId),
      tools: `<div class="pk-item-tools">
        <button type="button" class="pk-icon-btn" data-edit="${it.itemId}" aria-label="Edit label and tags">Edit</button>
        ${it.type === 'image' || it.hasThumb ? `<button type="button" class="pk-icon-btn" data-cover="${it.itemId}" aria-label="Use as cover" ${pack.coverItemId === it.itemId ? 'disabled' : ''}>${pack.coverItemId === it.itemId ? 'Cover' : 'Cover'}</button>` : ''}
        ${it.type === '3d' ? `<button type="button" class="pk-icon-btn" data-3d="${it.itemId}">${iconSVG('cube', 14)} 3D</button>` : ''}
        <button type="button" class="pk-icon-btn pk-danger" data-del="${it.itemId}" aria-label="Delete">${iconSVG('trash', 14)}</button>
      </div>`,
    })).join('') || '<p class="owner-muted pk-empty">No files yet. Add some above.</p>';
    const hint = $('#pkGenHint');
    if (hint) hint.textContent = sources.size ? `Source pictures: the ${sources.size} you ticked in Files (up to 4).` : 'Source pictures: the cover and up to two more of your pictures. To choose others, tick up to four in Files.';
  }
  async function reload() {
    const out = await act('packGet', { packId: pack.packId });
    items = out.items;
    Object.assign(pack, out.pack);
    drawItems();
    drawSheets();
  }
  let tpls = [];
  const picked = new Set();
  async function drawTemplates() {
    try { const out = await act('packTemplates'); tpls = out.templates || []; if (!picked.size) picked.add(out.defaultTemplateId); } catch (e) { $('#pkTpls').innerHTML = `<p class="pk-hint pk-danger">${esc(e.message)}</p>`; return; }
    $('#pkTpls').innerHTML = tpls.map((t) => `<label class="pk-tpl${picked.has(t.id) ? ' on' : ''}">
      <input type="checkbox" value="${esc(t.id)}" ${picked.has(t.id) ? 'checked' : ''} />
      <span class="pk-tpl-strip" aria-hidden="true">${t.panels.slice(0, 8).map((q) => `<i class="pk-tpl-p pk-f-${q.framing}${q.crop ? ' pk-f-headless' : ''}"></i>`).join('')}</span>
      <span class="pk-tpl-body"><b>${esc(t.name)}${t.isDefault ? ' <em class="pk-tag">Default</em>' : ''}</b><span>${esc(t.summary)}</span>
      <span class="pk-tpl-meta">${t.shots} ${t.shots === 1 ? 'shot' : 'shots'} · suits ${t.suits.map((m) => esc(m[0].toUpperCase() + m.slice(1))).join(', ')}</span></span></label>`).join('');
    countShots();
  }
  function countShots() {
    const n = tpls.filter((t) => picked.has(t.id)).reduce((a, t) => a + t.shots, 0);
    $('#pkShotCount').textContent = n ? `Uses ${n} of your free shots` : 'Pick a template';
    $('#pkStartSheet').disabled = !n;
    const one = picked.size === 1 ? tpls.find((t) => picked.has(t.id)) : null;
    const opts = one ? one.orderOptions : [];
    $('#pkOrderWrap').hidden = !opts.length;
    $('#pkOrder').innerHTML = `<option value="">As the template sets it</option>${opts.map((o) => `<option value="${esc(o)}">${esc(o.replace(/_/g, ' '))}</option>`).join('')}`;
  }
  $('#pkTpls').addEventListener('change', (e) => {
    const c = e.target.closest('input[type=checkbox]');
    if (!c) return;
    if (c.checked) { if (picked.size >= 6) { c.checked = false; return toast('Pick up to six templates in one run.', true); } picked.add(c.value); } else picked.delete(c.value);
    c.closest('.pk-tpl').classList.toggle('on', c.checked);
    countShots();
  });
  async function drawSheets() {
    let usage = null;
    let sheets = [];
    try { usage = await act('packUsage'); } catch (_) {}
    try { sheets = (await act('packSheets', { packId: pack.packId })).sheets || []; } catch (_) {}
    const u = usage ? `${usage.used} of ${usage.cap} free shots used today${usage.standIn ? ' · stand-in pictures until the image model has credit' : ''}${usage.on === false ? ' · reference shots are switched off' : ''}` : '';
    const st = { running: 'Making', done: 'Done', cancelled: 'Cancelled' };
    $('#pkSheets').innerHTML = (u ? `<li class="pk-meter">${esc(u)}</li>` : '') + (sheets.map((s) => `<li class="pk-key"><span>${iconSVG('refshots', 14)} ${esc(s.templateName || 'Sheet')} · ${esc(st[s.status] || s.status)} · ${s.shots.length} ${s.shots.length === 1 ? 'shot' : 'shots'}${s.shots.some((x) => x.flagged) ? ' · check flagged one' : ''}</span><a class="pk-icon-btn" href="/packs/review/${pack.packId}/${s.sheetId}">Review</a></li>`).join('') || '<li class="pk-hint">No sheets yet.</li>');
    if (usage && usage.on === false) $('#pkStartSheet').title = 'Reference shots are switched off on this site.';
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
    const tags = tagList($('#pkUpTags').value);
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
    const pick = t.closest('.pk-pick');
    if (pick) {
      const idv = pick.closest('[data-item]').dataset.item;
      if (pick.checked) { if (sources.size >= 4) { pick.checked = false; return toast('Pick at most four source pictures.', true); } sources.add(idv); } else sources.delete(idv);
      return drawItems();
    }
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
      try { await act('packItemDelete', { packId: pack.packId, itemId: it.itemId }); sources.delete(it.itemId); toast('Deleted.'); return reload(); } catch (err) { return toast(err.message, true); }
    }
  });

  async function linkFor(itemId) {
    return (await act('packLinks', { packId: pack.packId, itemIds: [itemId] })).files[0].url;
  }

  function editItem(it) {
    const box = openDialog(`<h3 style="margin:0 0 8px">Edit file</h3>
      <label class="pk-label" for="pkELabel">Label</label><input class="pk-input" id="pkELabel" maxlength="80" value="${esc(it.label)}" />
      <label class="pk-label" for="pkETags">Tags</label><input class="pk-input" id="pkETags" maxlength="200" value="${esc((it.tags || []).join(', '))}" />
      <label class="pk-label" for="pkENotes">Notes for agents</label><textarea class="pk-input pk-textarea" id="pkENotes" maxlength="1000">${esc(it.notes)}</textarea>
      ${it.type === '3d' ? `<label class="pk-label" for="pkEDesc">3D summary</label><textarea class="pk-input pk-textarea" id="pkEDesc" maxlength="600" placeholder="What the model shows, scale, rig">${esc((it.model3d && it.model3d.description) || '')}</textarea>${it.model3d ? `<p class="pk-hint">${esc(model3dText(it.model3d))}</p>` : ''}` : ''}
      <div class="pk-row" style="margin-top:14px"><button type="button" class="owner-btn owner-btn-primary" id="pkESave">Save</button></div>`);
    box.querySelector('#pkESave').onclick = (ev) => withBusy(ev.currentTarget, async () => {
      const body = { packId: pack.packId, itemId: it.itemId, label: box.querySelector('#pkELabel').value.trim(), tags: tagList(box.querySelector('#pkETags').value), notes: box.querySelector('#pkENotes').value.trim() };
      if (it.type === '3d') body.model3d = { ...(it.model3d || {}), description: box.querySelector('#pkEDesc').value.trim() };
      try { await act('packItemUpdate', body); closeDialog(); toast('Saved.'); await reload(); } catch (err) { toast(err.message, true); }
    });
  }

  // 3D: view, then make reference shots (saved to Reference shots) and a turntable video (saved to Video) in the browser.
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
    const templateIds = [...picked];
    if (!templateIds.length) return toast('Pick at least one template.', true);
    const body = { packId: pack.packId, templateIds, quality: $('#pkQuality').value };
    if (sources.size) body.sourceItemIds = [...sources];
    if ($('#pkNote').value.trim()) body.note = $('#pkNote').value.trim();
    if (templateIds.length === 1 && $('#pkOrder').value) body.order = $('#pkOrder').value;
    try {
      const out = await act('packSheetStart', body);
      location.href = `/packs/review/${pack.packId}/${out.sheets[0].sheetId}${out.sheets.length > 1 ? `?run=${out.runId}` : ''}`;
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
