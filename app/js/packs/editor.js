// /packs/edit/<id>: the pack editor. Details and identity, public or private, uploads for every set (with labels
// and tags), the file list (label, tags, cover, delete), 3D tools (browser-made angle shots and turntable) and
// angle sheets made from your pictures (reviewed on /packs/review/<id>/<sheet>).
import { esc, withBusy } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { act, uploadFile, uploadThumb, SET_ACCEPT, SET_LABEL, SET_ICON, bytesText, toast, tagList } from './packs-api.js?v=1';
import { itemTile, setTabs, previewItem, openDialog, closeDialog, model3dText } from './items-ui.js?v=1';
import { signInFirst } from './mine.js?v=1';

const UPLOAD_SETS = ['images', 'video', 'voice', 'audio', '3d'];
const SHOT_NAMES = { front: 'Front', three_quarter_left: '3/4 left', side_left: 'Side left', back: 'Back', three_quarter_right: '3/4 right', headshot: 'Headshot', full_body: 'Full body' };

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
  const canPublic = pack.origin !== 'likeness' && status.public !== false;
  document.title = `Edit ${pack.name} · Packs · AltarWord`;
  view.innerHTML = `
    <a class="pk-back" href="/packs/mine">${iconSVG('back', 16)} Your packs</a>
    <section class="pk-hero" style="padding-top:4px">
      <p class="pk-eyebrow">Edit pack</p>
      <h1 class="pk-title" id="pkTitle">${esc(pack.name)}</h1>
      <div class="pk-row">
        <a class="owner-btn" href="/pk/${pack.packId}">${iconSVG('eye', 16)} View page</a>
        <a class="owner-btn" href="/packs/keys/${pack.packId}">${iconSVG('key', 16)} Share keys</a>
        <span class="pk-meter">${pack.itemCount} ${pack.itemCount === 1 ? "file" : "files"} · ${bytesText(pack.bytes)}</span>
      </div>
    </section>

    <section class="pk-panel">
      <h2>${iconSVG('lock', 18)} Who can see it</h2>
      <div class="pk-row" role="group" aria-label="Visibility">
        <button type="button" class="pk-chip" data-vis="private" aria-pressed="${pack.visibility === 'private'}">${iconSVG('lock', 14)} Private</button>
        <button type="button" class="pk-chip" data-vis="public" aria-pressed="${pack.visibility === 'public'}" ${canPublic ? '' : 'disabled'}>Public</button>
      </div>
      <p class="pk-hint">${pack.origin === 'likeness' ? 'Likeness packs stay private for now. Share them with a share key.' : 'Private: only you, your agents (if allowed below) and people with a share key. Public: listed in the gallery with its own link.'}</p>
      <label class="pk-switch" style="margin-top:10px"><input type="checkbox" id="pkAgentsRead" ${pack.agentsCanRead !== false ? 'checked' : ''} ${level(pack) ? '' : 'disabled'} /> My own agents can read this pack</label>
    </section>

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

    <section class="pk-panel" id="pkGenPanel">
      <h2>${iconSVG('angles', 18)} Angle shots</h2>
      <p class="pk-hint" id="pkGenHint">Pick one to four pictures below as sources, then make an angle sheet. You keep, redo or throw away each shot.</p>
      <div class="pk-row" style="margin-top:8px">
        <select class="pk-input pk-select" id="pkQuality" aria-label="Quality"><option value="medium">Medium quality</option><option value="high">High quality</option></select>
        <button type="button" class="owner-btn owner-btn-primary" id="pkStartSheet" disabled>Make angle sheet</button>
      </div>
      <div class="pk-row" id="pkShotPick" style="margin-top:10px">${Object.entries(SHOT_NAMES).map(([k, l]) => `<label class="pk-switch"><input type="checkbox" value="${k}" checked /> ${l}</label>`).join('')}</div>
      <ul class="pk-keys" id="pkSheets"></ul>
    </section>

    <h2 class="pk-h2">${iconSVG('packs', 18)} Files</h2>
    <div class="pk-tabs" id="pkSets"></div>
    <div class="pk-items" id="pkItems"></div>

    <section class="pk-panel" style="margin-top:26px">
      <h2 class="pk-danger">${iconSVG('trash', 18)} Delete pack</h2>
      <p class="pk-hint">Deletes the pack, every file in it and every share key. This can't be undone.</p>
      <div class="pk-row" style="margin-top:10px"><button type="button" class="owner-btn owner-btn-danger" id="pkDelete" ${pack.yourAccess === 'manage' ? '' : 'disabled'}>Delete this pack</button></div>
    </section>`;

  const $ = (s) => view.querySelector(s);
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
    $('#pkStartSheet').disabled = !sources.size;
    $('#pkGenHint').textContent = sources.size ? `${sources.size} source picture${sources.size > 1 ? 's' : ''} picked (up to 4).` : 'Pick one to four pictures below as sources (tick them), then make an angle sheet. You keep, redo or throw away each shot.';
  }
  async function reload() {
    const out = await act('packGet', { packId: pack.packId });
    items = out.items;
    Object.assign(pack, out.pack);
    drawItems();
    drawSheets();
  }
  async function drawSheets() {
    let usage = null;
    let sheets = [];
    try { usage = await act('packUsage'); } catch (_) {}
    try { sheets = (await act('packSheets', { packId: pack.packId })).sheets || []; } catch (_) {}
    const u = usage ? `${usage.used} of ${usage.cap} free shots used today${usage.standIn ? ' · stand-in pictures until the image key is added' : ''}${usage.on === false ? ' · angle shots are switched off' : ''}` : '';
    $('#pkSheets').innerHTML = (u ? `<li class="pk-meter">${esc(u)}</li>` : '') + sheets.map((s) => `<li class="pk-key"><span>${iconSVG('angles', 14)} Sheet ${esc(s.sheetId.slice(-6))} · ${esc(s.status)} · ${s.shots.length} shots · ${esc(s.quality || '')}</span><a class="pk-icon-btn" href="/packs/review/${pack.packId}/${s.sheetId}">Review</a></li>`).join('');
    if (usage && usage.on === false) $('#pkStartSheet').title = 'Angle shots are switched off on this site.';
  }
  drawItems();
  drawSheets();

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
          const v3 = await import('./viewer3d.js?v=1');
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

  // 3D: view, then make angle shots (saved to Angles) and a turntable video (saved to Video) in the browser.
  async function threeTools(it) {
    const box = openDialog(`<h3 style="margin:0 0 8px">${iconSVG('cube', 18)} ${esc(it.label || '3D model')}</h3>
      <div class="pk-viewer" id="pk3v"></div>
      <p class="pk-hint" id="pk3s"></p>
      <div class="pk-row" style="margin-top:10px">
        <button type="button" class="owner-btn owner-btn-primary" id="pk3a" disabled>${iconSVG('angles', 16)} Make 8 angle shots</button>
        <button type="button" class="owner-btn" id="pk3t" disabled>${iconSVG('video', 16)} Make turntable video</button>
      </div>
      <p class="pk-meter" id="pk3p"></p>
      <div class="pk-renders" id="pk3r"></div>`);
    let v;
    try {
      const { mountViewer } = await import('./viewer3d.js?v=1');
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
        await uploadFile(pack.packId, file, { set: 'angles', label: `${it.label || '3D'} · ${s.shot.replace(/_/g, ' ')}`, tags: ['render', s.shot], source: 'rendered', shot: s.shot, fromItemId: it.itemId });
      }
      prog.textContent = `Saved ${shots.length} angle shots to Angles.`;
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

  // Angle sheet from source pictures.
  $('#pkStartSheet').onclick = (ev) => withBusy(ev.currentTarget, async () => {
    const shots = [...view.querySelectorAll('#pkShotPick input:checked')].map((x) => x.value);
    if (!shots.length) return toast('Pick at least one shot.', true);
    try {
      const out = await act('packSheetStart', { packId: pack.packId, sourceItemIds: [...sources], shots, quality: $('#pkQuality').value });
      location.href = `/packs/review/${pack.packId}/${out.sheetId}`;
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
