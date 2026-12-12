// /packs/review/<pack>/<sheet>: review an angle sheet. Each shot: keep (saved to Angles), redo (makes it again and
// uses one free shot), or throw away. Cancel the sheet stops what is still being made and gives those credits back.
import { esc } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { act, toast } from './packs-api.js?v=1';
import { signInFirst } from './mine.js?v=1';

const NAME = { front: 'Front', three_quarter_left: '3/4 left', side_left: 'Side left', back: 'Back', three_quarter_right: '3/4 right', headshot: 'Headshot', full_body: 'Full body' };
const STATE = { queued: 'Waiting', running: 'Making', ready: 'Ready to review', kept: 'Kept in Angles', discarded: 'Thrown away', failed: 'Failed (credit given back)', cancelled: 'Cancelled (credit given back)' };
const shotName = (s) => NAME[s] || (s.startsWith('expr_') ? `Expression: ${s.slice(5)}` : s.replace(/_/g, ' '));

export async function render({ view, user, route }) {
  if (!user) return signInFirst(view, location.pathname);
  let timer = null;
  let sheet = null;
  view.innerHTML = `
    <a class="pk-back" href="/packs/edit/${route.id}">${iconSVG('back', 16)} Back to the pack</a>
    <section class="pk-hero" style="padding-top:4px">
      <p class="pk-eyebrow">Angle sheet</p>
      <h1 class="pk-title">Review the shots</h1>
      <p class="pk-lead">Keep the ones that look like your character. Redo uses one free shot; throwing away costs nothing more.</p>
      <p class="pk-note" id="pkStand" hidden>These are stand-in pictures in AltarWord's colours, because the image key isn't added yet. Real angle shots start as soon as it is.</p>
      <div class="pk-row"><span class="pk-meter" id="pkSheetState"></span><button type="button" class="owner-btn" id="pkKeepAll" disabled>Keep all ready</button><button type="button" class="owner-btn owner-btn-danger" id="pkCancel">Cancel sheet</button></div>
    </section>
    <div class="pk-shots" id="pkShots"><div class="pk-spin"></div></div>`;
  const $ = (s) => view.querySelector(s);

  async function load() {
    try {
      sheet = await act('packSheetGet', { packId: route.id, sheetId: route.sheetId });
    } catch (e) {
      $('#pkShots').innerHTML = `<p class="owner-muted pk-empty">${esc(e.message)}</p>`;
      return;
    }
    $('#pkStand').hidden = !sheet.standIn;
    const ready = sheet.shots.filter((s) => s.status === 'ready').length;
    const busy = sheet.shots.some((s) => s.status === 'queued' || s.status === 'running');
    $('#pkSheetState').textContent = `${sheet.status === 'cancelled' ? 'Cancelled' : busy ? 'Making shots' : 'Done'} · ${sheet.quality} quality · ${ready} ready`;
    $('#pkKeepAll').disabled = !ready;
    $('#pkCancel').disabled = sheet.status === 'cancelled' || sheet.status === 'done';
    $('#pkShots').innerHTML = sheet.shots.map((s) => {
      const img = s.previewUrl ? `<img class="pk-thumb" src="${esc(s.previewUrl)}" alt="${esc(shotName(s.shot))}" />` : `<div class="pk-thumb">${s.status === 'queued' || s.status === 'running' ? '<div class="pk-spin"></div>' : iconSVG(s.status === 'kept' ? 'check' : 'angles', 30)}</div>`;
      const acts = s.status === 'ready'
        ? `<button type="button" class="pk-icon-btn" data-d="keep" data-s="${s.shot}">${iconSVG('check', 14)} Keep</button><button type="button" class="pk-icon-btn" data-d="regenerate" data-s="${s.shot}">${iconSVG('refresh', 14)} Redo</button><button type="button" class="pk-icon-btn pk-danger" data-d="discard" data-s="${s.shot}">${iconSVG('trash', 14)}</button>`
        : s.status === 'failed' || s.status === 'discarded' ? `<button type="button" class="pk-icon-btn" data-d="regenerate" data-s="${s.shot}">${iconSVG('refresh', 14)} Try again</button>` : '';
      return `<div class="pk-shot">${img}<div class="pk-shot-body"><span class="pk-shot-name">${esc(shotName(s.shot))}</span><span class="pk-shot-state">${esc(STATE[s.status] || s.status)}${s.attempt > 1 ? ` · try ${s.attempt}` : ''}${s.error ? ` · ${esc(s.error)}` : ''}</span><div class="pk-shot-acts">${acts}</div></div></div>`;
    }).join('');
    clearTimeout(timer);
    if (busy && sheet.status !== 'cancelled') timer = setTimeout(load, 4000);
  }

  async function decide(shot, decision) {
    try {
      await act('packShotDecide', { packId: route.id, sheetId: route.sheetId, shot, decision });
      toast(decision === 'keep' ? 'Kept. It is in Angles now.' : decision === 'regenerate' ? 'Making it again.' : 'Thrown away.');
    } catch (e) { toast(e.message, true); }
  }
  view.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    b.disabled = true;
    await decide(b.dataset.s, b.dataset.d);
    load();
  });
  $('#pkKeepAll').onclick = async () => {
    for (const s of sheet.shots.filter((x) => x.status === 'ready')) await decide(s.shot, 'keep');
    load();
  };
  $('#pkCancel').onclick = async () => {
    if (!confirm('Cancel this sheet? Shots still being made stop, and their credits come back. Kept shots stay.')) return;
    try { await act('packSheetCancel', { packId: route.id, sheetId: route.sheetId }); toast('Sheet cancelled.'); } catch (err) { toast(err.message, true); }
    load();
  };
  await load();
}
