// /packs/review/<pack>/<sheet>[?run=<runId>]: review a reference sheet. Each shot: keep (saved to Reference
// shots), redo (makes it again and uses one free shot) or delete. Keep all keeps every ready shot. Cancel stops
// what is still waiting and gives those shots back. A run with several templates shows a tab per sheet.
// New sheets (Dec 24, mode one_image) are ONE picture: the page shows a progress state while it is made, then the
// sheet itself with Keep (saves it and goes back to the pack), Redo and Delete. Older panel-by-panel sheets still show.
import { esc } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { act, toast, AI_NOTE } from './packs-api.js?v=6';
import { signInFirst } from './mine.js?v=4';

const OLD = { front: 'Front', three_quarter_left: '3/4 left', side_left: 'Side left', back: 'Back', three_quarter_right: '3/4 right', headshot: 'Headshot', full_body: 'Full body' };
const STATE = { waiting: 'Waits for the face', queued: 'In line', running: 'Making', ready: 'Ready to review', kept: 'Kept', discarded: 'Deleted', failed: 'Failed (shot given back)', cancelled: 'Cancelled (shot given back)' };
const nameOf = (s) => s.label || OLD[s.shot] || (s.shot.startsWith('expr_') ? `Expression: ${s.shot.slice(5)}` : s.shot.replace(/_/g, ' '));
const open = (s) => ['waiting', 'queued', 'running'].includes(s.status);

export async function render({ view, user, route }) {
  if (!user) return signInFirst(view, location.pathname);
  const runId = new URLSearchParams(location.search).get('run');
  let timer = null;
  let sheet = null;
  let sheetId = route.sheetId;
  view.innerHTML = `
    <a class="pk-back" href="/packs/edit/${route.id}#shots" data-back="/packs/edit/${route.id}#shots">${iconSVG('back', 16)} Back</a>
    <section class="pk-hero" style="padding-top:4px">
      <p class="pk-eyebrow" id="pkTplName">Reference shots</p>
      <h1 class="pk-title" id="pkTitle">Review the shots</h1>
      <p class="pk-lead" id="pkLead">Keep the ones that look like your character. Redo uses one free shot; deleting costs nothing more.</p>
      <p class="pk-ai-note">${iconSVG('sparkle', 14)} ${AI_NOTE}</p>
      <p class="pk-note" id="pkStand" hidden>Test pictures from the automated tests. Not made by an image model.</p>
      <p class="pk-gen-err" id="pkGenErr" role="alert" hidden></p>
      <nav class="pk-run-tabs" id="pkRunTabs" hidden aria-label="Sheets in this run"></nav>
      <div class="pk-row"><span class="pk-meter" id="pkSheetState"><span class="pk-line" style="width:140px;display:inline-block"></span></span><button type="button" class="owner-btn" id="pkKeepAll" disabled>${iconSVG('check', 15)} Keep all ready</button><button type="button" class="owner-btn owner-btn-danger" id="pkCancel" disabled>Cancel sheet</button></div>
    </section>
    <div class="pk-shots" id="pkShots"><div class="pk-one-stage pk-skel" aria-hidden="true" style="aspect-ratio:3 / 2"></div></div>
    <div id="pkCombined"></div>`;
  const $ = (s) => view.querySelector(s);

  async function tabs() {
    if (!runId) return;
    try {
      const out = await act('packSheets', { packId: route.id });
      const mine = out.sheets.filter((s) => s.runId === runId).reverse();
      if (mine.length < 2) return;
      $('#pkRunTabs').hidden = false;
      $('#pkRunTabs').innerHTML = mine.map((s) => `<button type="button" class="pk-run-tab" data-sheet="${esc(s.sheetId)}" aria-pressed="${s.sheetId === sheetId}">${esc(s.templateName)}</button>`).join('');
    } catch (_) { /* tabs are a convenience */ }
  }

  async function load() {
    try {
      sheet = await act('packSheetGet', { packId: route.id, sheetId });
    } catch (e) {
      $('#pkShots').innerHTML = `<p class="owner-muted pk-empty">${esc(e.message)}</p>`;
      return;
    }
    $('#pkTplName').textContent = `Reference shots · ${sheet.templateName}`;
    if (sheet.updatedAt && !load.seen) { const t = Date.parse(sheet.updatedAt); if (t && Date.now() - t < 10 * 60 * 1000) started = t; }
    load.seen = true;
    $('#pkStand').hidden = !sheet.standIn;
    if (sheet.mode === 'one_image') return drawOne();
    view.classList.remove('pk-rv-one');
    const failed = sheet.shots.filter((s) => s.status === 'failed' && s.error);
    const errBox = $('#pkGenErr');
    if (errBox) {
      errBox.hidden = !failed.length;
      errBox.innerHTML = failed.length ? `${iconSVG('alert', 16)} <span><b>${failed.length === sheet.shots.length ? "No shots were made." : `${failed.length} of ${sheet.shots.length} shots failed.`}</b> ${esc(failed[0].error)}${failed[0].errorCode ? ` <code>${esc(failed[0].errorCode)}</code>` : ''}</span>` : '';
    }
    const ready = sheet.shots.filter((s) => s.status === 'ready').length;
    const busy = sheet.shots.some(open);
    const flagged = sheet.shots.filter((s) => s.flagged && s.status === 'ready').length;
    const kept = sheet.shots.filter((s) => s.status === 'kept').length;
    $('#pkKeepAll').style.display = ready ? '' : 'none';
    $('#pkSheetState').textContent = `${sheet.status === 'cancelled' ? 'Cancelled' : busy ? 'Making shots' : ready ? 'Ready to review' : kept ? 'Saved' : 'Finished'} · ${sheet.quality} quality${ready ? ` · ${ready} ready` : ''}${kept ? ` · ${kept} kept` : ''}${flagged ? ` · ${flagged} flagged by the check` : ''}${sheet.suits && sheet.suits.length ? ` · suits ${sheet.suits.join(', ')}` : ''}`;
    $('#pkKeepAll').disabled = !ready;
    const cancellable = sheet.status !== 'cancelled' && sheet.shots.some((s) => s.status === 'waiting' || s.status === 'queued');
    $('#pkCancel').disabled = !cancellable;
    $('#pkCancel').style.display = cancellable ? '' : 'none'; // a finished, failed or cancelled sheet has nothing left to cancel
    $('#pkShots').innerHTML = sheet.shots.map((s) => {
      const img = s.previewUrl ? `<img class="pk-thumb" src="${esc(s.previewUrl)}" alt="${esc(nameOf(s))}" />` : `<div class="pk-thumb">${open(s) ? `<div class="pk-spin" role="img" aria-label="${esc(STATE[s.status])}"></div>` : iconSVG(s.status === 'kept' ? 'check' : 'refshots', 30)}</div>`;
      const acts = s.status === 'ready'
        ? `<button type="button" class="pk-icon-btn" data-d="keep" data-s="${s.shot}">${iconSVG('check', 14)} Keep</button><button type="button" class="pk-icon-btn" data-d="redo" data-s="${s.shot}">${iconSVG('refresh', 14)} Redo</button><button type="button" class="pk-icon-btn pk-danger" data-d="delete" data-s="${s.shot}" aria-label="Delete">${iconSVG('trash', 14)}</button>`
        : s.status === 'failed' || s.status === 'discarded' ? `<button type="button" class="pk-icon-btn" data-d="redo" data-s="${s.shot}">${iconSVG('refresh', 14)} Try again</button>` : '';
      const badge = s.anchor ? '<em class="pk-tag">Face first</em>' : s.crop === 'no_head' ? '<em class="pk-tag">Headless</em>' : '';
      // AW-11: what the direction check found on a one-image sheet: mirrored panels, and problems only a Redo fixes.
      const o = s.orientation;
      const orient = s.status === 'ready' && o ? `<span class="pk-shot-check${o.problems.length ? ' pk-flag' : ''}">${!o.checked ? 'Direction check could not run; look at the side views yourself.' : `${o.mirrored.length ? `Turned to face the right way: ${esc(o.mirrored.join(', '))}. ` : ''}${o.problems.length ? `Needs a Redo: ${esc(o.problems.join('; '))}` : 'Side views face the right way.'}`}</span>` : '';
      const check = s.status === 'ready' && s.score !== null ? `<span class="pk-shot-check${s.flagged ? ' pk-flag' : ''}">${s.flagged ? `Check: ${s.score}/10, ${esc(s.problem || 'may not match')}` : `Check: ${s.score}/10`}${s.retried ? ' · made twice' : ''}</span>` : '';
      return `<div class="pk-shot${s.flagged ? ' flagged' : ''}">${img}<div class="pk-shot-body"><span class="pk-shot-name">${esc(nameOf(s))} ${badge}</span><span class="pk-shot-state">${esc(STATE[s.status] || s.status)}${s.attempt > 1 ? ` · try ${s.attempt}` : ''}</span>${check}${orient}<div class="pk-shot-acts">${acts}</div></div></div>`;
    }).join('');
    $('#pkCombined').innerHTML = sheet.sheetItemId ? `<p class="pk-hint" style="margin-top:14px">${iconSVG('refshots', 14)} The whole sheet was also saved as one picture in Assets › Reference sheets.</p>` : '';
    clearTimeout(timer);
    if (busy && sheet.status !== 'cancelled') timer = setTimeout(load, 4000);
  }

  // ---------- one picture per sheet ----------
  let started = Date.now();
  function aspectCss(a) { const m = /^(\d+):(\d+)$/.exec(a || ''); return m ? `${m[1]} / ${m[2]}` : '3 / 2'; }
  function drawOne() {
    view.classList.add('pk-rv-one');
    const s = sheet.shots[0] || { status: 'failed', shot: 'sheet' };
    const busy = open(s) && sheet.status !== 'cancelled';
    $('#pkRunTabs').hidden = true;
    $('#pkKeepAll').style.display = 'none';
    const cancellable = sheet.status !== 'cancelled' && s.status === 'queued';
    $('#pkCancel').style.display = cancellable ? '' : 'none';
    $('#pkCancel').disabled = !cancellable;
    $('#pkStand').hidden = !sheet.standIn;
    const errBox = $('#pkGenErr');
    errBox.hidden = true; errBox.innerHTML = '';
    const head = { ready: 'Your sheet is ready', kept: 'Saved to Assets › Reference sheets', failed: "The sheet wasn't made", discarded: 'Sheet deleted', cancelled: 'Sheet cancelled' };
    $('#pkTitle').textContent = busy ? 'Making your sheet' : head[s.status] || 'Your sheet';
    $('#pkLead').textContent = busy ? `The whole ${sheet.templateName} is made as one picture. This usually takes 15 to 40 seconds; you can leave this page and come back.`
      : s.status === 'ready' ? 'Check it looks like your character. Keep saves it to this pack. Redo makes a new one and uses one free sheet. Delete costs nothing more.'
      : s.status === 'kept' ? 'It is in this pack now, in Reference shots, ready for agents and video models.'
      : s.status === 'failed' ? 'Nothing was saved and your free sheet was given back.'
      : s.status === 'discarded' ? 'Nothing was saved. You can make it again.' : 'Nothing was made, and your free sheet was given back.';
    const panels = (sheet.panels || []).map((q) => esc(q.label)).join(' · ');
    const meta = `${esc(sheet.templateName)}${panels ? ` · ${panels}` : ''}`;
    $('#pkSheetState').textContent = busy ? (s.status === 'queued' ? 'In line…' : 'Making…') : '';
    let body = '';
    if (busy) {
      const secs = Math.max(0, Math.round((Date.now() - started) / 1000));
      body = `<div class="pk-one-stage pk-one-busy" style="aspect-ratio:${aspectCss(sheet.aspect)}" role="status" aria-live="polite">
        <div class="pk-one-shimmer"></div>
        <div class="pk-one-busy-txt"><div class="pk-spin" aria-hidden="true"></div><b>${s.status === 'queued' ? 'Waiting to start' : 'Drawing every panel'}</b><span id="pkElapsed">${secs ? `${secs} s` : ''}</span></div>
      </div><p class="pk-hint pk-one-meta">${meta}</p>`;
    } else if (s.previewUrl && (s.status === 'ready' || s.status === 'kept')) {
      body = `<figure class="pk-one-stage"><a href="${esc(s.previewUrl)}" target="_blank" rel="noopener"><img src="${esc(s.previewUrl)}" alt="${esc(sheet.templateName)}: the generated reference sheet" /></a></figure>
        <p class="pk-hint pk-one-meta">${meta}${s.attempt > 1 ? ` · try ${s.attempt}` : ''}</p>`;
    } else if (s.status === 'failed') {
      body = `<p class="pk-gen-err pk-one-err" role="alert">${iconSVG('alert', 16)} <span>${esc(s.error || 'The image model did not return a picture.')}${s.errorCode ? ` <code>${esc(s.errorCode)}</code>` : ''}</span></p>`;
    } else if (s.status === 'kept') {
      body = '<p class="pk-hint">The saved picture was removed from the pack.</p>';
    }
    const acts = s.status === 'ready'
      ? `<button type="button" class="owner-btn owner-btn-primary" data-d="keep" data-s="sheet">${iconSVG('check', 15)} Keep and save</button><button type="button" class="owner-btn" data-d="redo" data-s="sheet">${iconSVG('refresh', 15)} Redo</button><button type="button" class="owner-btn owner-btn-danger" data-d="delete" data-s="sheet">${iconSVG('trash', 15)} Delete</button>`
      : s.status === 'kept' ? `<a class="owner-btn owner-btn-primary" href="/packs/edit/${esc(route.id)}#sheets">${iconSVG('folder', 15)} See it in Assets</a><a class="owner-btn" href="/packs/edit/${esc(route.id)}#shots">${iconSVG('refshots', 15)} Make another</a>`
      : s.status === 'failed' || s.status === 'discarded' ? `<button type="button" class="owner-btn owner-btn-primary" data-d="redo" data-s="sheet">${iconSVG('refresh', 15)} Try again</button><a class="owner-btn" href="/packs/edit/${esc(route.id)}#shots">Back to the pack</a>`
      : sheet.status === 'cancelled' ? `<a class="owner-btn" href="/packs/edit/${esc(route.id)}#shots">Back to the pack</a>` : '';
    $('#pkShots').innerHTML = `${body}<div class="pk-row pk-one-acts">${acts}</div>`;
    $('#pkCombined').innerHTML = '';
    clearTimeout(timer);
    if (busy) {
      timer = setTimeout(load, 3000);
      clearInterval(drawOne.tick);
      drawOne.tick = setInterval(() => { const el = view.querySelector('#pkElapsed'); if (!el) return clearInterval(drawOne.tick); el.textContent = `${Math.round((Date.now() - started) / 1000)} s`; }, 1000);
    } else clearInterval(drawOne.tick);
  }

  async function decide(shot, decision, quiet) {
    try {
      await act('packShotDecide', { packId: route.id, sheetId, shot, decision });
      if (!quiet) toast(decision === 'keep' ? 'Kept. It is in Reference shots now.' : decision === 'redo' ? 'Making it again.' : 'Deleted.');
    } catch (e) { toast(e.message, true); }
  }
  view.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-sheet]');
    if (t) {
      sheetId = t.dataset.sheet;
      history.replaceState(history.state, '', `/packs/review/${route.id}/${sheetId}?run=${runId}`);
      view.querySelectorAll('.pk-run-tab').forEach((b) => b.setAttribute('aria-pressed', String(b === t)));
      return load();
    }
    const b = e.target.closest('[data-d]');
    if (!b) return;
    const one = sheet && sheet.mode === 'one_image';
    if (one && b.dataset.d === 'delete' && !confirm('Delete this sheet? Nothing is saved.')) return;
    view.querySelectorAll('[data-d]').forEach((x) => { x.disabled = true; });
    if (one && b.dataset.d === 'keep') {
      try {
        await act('packShotDecide', { packId: route.id, sheetId, shot: 'sheet', decision: 'keep' });
        try { sessionStorage.setItem('pkToast', 'Sheet saved to Assets › Reference sheets.'); } catch (_) {}
        location.href = `/packs/edit/${route.id}#sheets`;
        return;
      } catch (err) { toast(err.message, true); return load(); }
    }
    if (one && b.dataset.d === 'redo') {
      started = Date.now();
      // Show the progress panel at once; the server call takes a few seconds and the page used to sit still meanwhile.
      if (sheet.shots[0]) { sheet.shots[0] = { ...sheet.shots[0], status: 'queued', previewUrl: '' }; drawOne(); clearTimeout(timer); }
    }
    await decide(b.dataset.s, b.dataset.d, one && b.dataset.d === 'redo');
    load();
  });
  $('#pkKeepAll').onclick = async () => {
    $('#pkKeepAll').disabled = true;
    try { const out = await act('packSheetKeepAll', { packId: route.id, sheetId }); toast(`Kept ${out.kept} ${out.kept === 1 ? 'shot' : 'shots'}.`); } catch (e) { toast(e.message, true); }
    load();
  };
  $('#pkCancel').onclick = async () => {
    if (!confirm('Cancel this sheet? Shots not made yet stop, and those free shots come back. Finished shots stay for you to keep or delete.')) return;
    try { await act('packSheetCancel', { packId: route.id, sheetId }); toast('Sheet cancelled.'); } catch (err) { toast(err.message, true); }
    load();
  };
  await tabs();
  await load();
}
