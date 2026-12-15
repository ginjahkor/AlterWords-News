// /packs/review/<pack>/<sheet>[?run=<runId>]: review a reference sheet. Each shot: keep (saved to Reference
// shots), redo (makes it again and uses one free shot) or delete. Keep all keeps every ready shot. Cancel stops
// what is still waiting and gives those shots back. A run with several templates shows a tab per sheet.
// The face comes first: the other shots wait for it, then copy it.
import { esc } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { act, toast, AI_NOTE } from './packs-api.js?v=2';
import { signInFirst } from './mine.js?v=2';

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
      <h1 class="pk-title">Review the shots</h1>
      <p class="pk-lead">Keep the ones that look like your character. Redo uses one free shot; deleting costs nothing more.</p>
      <p class="pk-ai-note">${iconSVG('sparkle', 14)} ${AI_NOTE}</p>
      <p class="pk-note" id="pkStand" hidden>Test pictures from the automated tests. Not made by an image model.</p>
      <p class="pk-gen-err" id="pkGenErr" role="alert" hidden></p>
      <nav class="pk-run-tabs" id="pkRunTabs" hidden aria-label="Sheets in this run"></nav>
      <div class="pk-row"><span class="pk-meter" id="pkSheetState"><span class="pk-line" style="width:140px;display:inline-block"></span></span><button type="button" class="owner-btn" id="pkKeepAll" disabled>${iconSVG('check', 15)} Keep all ready</button><button type="button" class="owner-btn owner-btn-danger" id="pkCancel" disabled>Cancel sheet</button></div>
    </section>
    <div class="pk-shots" id="pkShots">${'<div class="pk-shot pk-skel" aria-hidden="true"><div class="pk-thumb"></div><div class="pk-shot-body"><div class="pk-line" style="width:60%"></div></div></div>'.repeat(3)}</div>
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
    $('#pkStand').hidden = !sheet.standIn;
    const failed = sheet.shots.filter((s) => s.status === 'failed' && s.error);
    const errBox = $('#pkGenErr');
    if (errBox) {
      errBox.hidden = !failed.length;
      errBox.innerHTML = failed.length ? `${iconSVG('alert', 16)} <span><b>${failed.length === sheet.shots.length ? "No shots were made." : `${failed.length} of ${sheet.shots.length} shots failed.`}</b> ${esc(failed[0].error)}${failed[0].errorCode ? ` <code>${esc(failed[0].errorCode)}</code>` : ''}</span>` : '';
    }
    const ready = sheet.shots.filter((s) => s.status === 'ready').length;
    const busy = sheet.shots.some(open);
    const flagged = sheet.shots.filter((s) => s.flagged && s.status === 'ready').length;
    $('#pkSheetState').textContent = `${sheet.status === 'cancelled' ? 'Cancelled' : busy ? 'Making shots' : 'Done'} · ${sheet.quality} quality · ${ready} ready${flagged ? ` · ${flagged} flagged by the check` : ''}${sheet.suits && sheet.suits.length ? ` · suits ${sheet.suits.join(', ')}` : ''}`;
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
      const check = s.status === 'ready' && s.score !== null ? `<span class="pk-shot-check${s.flagged ? ' pk-flag' : ''}">${s.flagged ? `Check: ${s.score}/10, ${esc(s.problem || 'may not match')}` : `Check: ${s.score}/10`}${s.retried ? ' · made twice' : ''}</span>` : '';
      return `<div class="pk-shot${s.flagged ? ' flagged' : ''}">${img}<div class="pk-shot-body"><span class="pk-shot-name">${esc(nameOf(s))} ${badge}</span><span class="pk-shot-state">${esc(STATE[s.status] || s.status)}${s.attempt > 1 ? ` · try ${s.attempt}` : ''}</span>${check}<div class="pk-shot-acts">${acts}</div></div></div>`;
    }).join('');
    $('#pkCombined').innerHTML = sheet.sheetItemId ? `<p class="pk-hint" style="margin-top:14px">${iconSVG('refshots', 14)} The whole sheet was also saved as one picture in Reference shots.</p>` : '';
    clearTimeout(timer);
    if (busy && sheet.status !== 'cancelled') timer = setTimeout(load, 4000);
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
    b.disabled = true;
    await decide(b.dataset.s, b.dataset.d);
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
