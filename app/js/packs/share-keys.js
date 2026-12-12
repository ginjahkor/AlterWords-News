// /packs/keys/<id>: share keys for a pack. Make a key (with a label and an optional end date), copy the link,
// and turn a key off. Turning a key off also stops every file link made with it. The full key shows once.
import { esc, copyText, withBusy, formatDate } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { act, toast } from './packs-api.js?v=1';
import { signInFirst } from './mine.js?v=1';

export async function render({ view, user, route }) {
  if (!user) return signInFirst(view, location.pathname);
  let pack;
  try {
    pack = (await act('packGet', { packId: route.id })).pack;
  } catch (e) {
    view.innerHTML = `<section class="pk-hero"><h1 class="pk-title">Can't open share keys</h1><p class="pk-lead">${esc(e.message)}</p></section>`;
    return;
  }
  view.innerHTML = `
    <a class="pk-back" href="/packs/edit/${pack.packId}">${iconSVG('back', 16)} ${esc(pack.name)}</a>
    <section class="pk-hero" style="padding-top:4px">
      <p class="pk-eyebrow">Share keys</p>
      <h1 class="pk-title">Share ${esc(pack.name)}</h1>
      <p class="pk-lead">A share key opens this pack for one person or agent, even while it's private. They can see and download its files, but can't change anything. Turn a key off any time: its file links stop working too.</p>
    </section>
    <form class="pk-panel" id="pkKeyForm">
      <h2>${iconSVG('key', 18)} New key</h2>
      <div class="pk-two">
        <div><label class="pk-label" for="pkKLabel">Who it's for</label><input class="pk-input" id="pkKLabel" maxlength="60" placeholder="For example: Ada's video agent" /></div>
        <div><label class="pk-label" for="pkKDays">Ends</label><select class="pk-input" id="pkKDays"><option value="">Never (until you turn it off)</option><option value="1">In 1 day</option><option value="7">In 7 days</option><option value="30">In 30 days</option><option value="90">In 90 days</option></select></div>
      </div>
      <div class="pk-row" style="margin-top:14px"><button class="owner-btn owner-btn-primary" type="submit" id="pkKMake">Make key</button></div>
      <div id="pkKNew"></div>
    </form>
    <h2 class="pk-h2">Keys</h2>
    <ul class="pk-keys" id="pkKeys"><li><div class="pk-spin"></div></li></ul>`;
  const $ = (s) => view.querySelector(s);
  async function list() {
    try {
      const out = await act('packShareList', { packId: pack.packId });
      $('#pkKeys').innerHTML = out.shares.map((s) => {
        const off = s.revoked || s.status === 'revoked';
        const ended = s.expiresAt && new Date(s.expiresAt) < new Date();
        return `<li class="pk-key${off || ended ? ' revoked' : ''}"><div><strong>${esc(s.label || 'Share key')}</strong><div class="pk-meter">${esc(s.hint || '')} · made ${esc(formatDate(s.createdAt))}${s.expiresAt ? ` · ${ended ? 'ended' : 'ends'} ${esc(formatDate(s.expiresAt))}` : ''}${s.uses != null ? ` · used ${s.uses} times` : ''}${off ? ' · turned off' : ''}</div></div>${off || ended ? '' : `<button type="button" class="pk-icon-btn pk-danger" data-revoke="${esc(s.shareId)}">Turn off</button>`}</li>`;
      }).join('') || '<li class="owner-muted">No keys yet.</li>';
    } catch (e) {
      $('#pkKeys').innerHTML = `<li class="owner-muted">${esc(e.message)}</li>`;
    }
  }
  $('#pkKeyForm').addEventListener('submit', (e) => {
    e.preventDefault();
    withBusy($('#pkKMake'), async () => {
      try {
        const days = $('#pkKDays').value;
        const out = await act('packShareCreate', { packId: pack.packId, label: $('#pkKLabel').value.trim() || undefined, ...(days ? { days: Number(days) } : {}) });
        const link = `${location.origin}/pk/${pack.packId}?key=${encodeURIComponent(out.key)}`;
        $('#pkKNew').innerHTML = `<div class="pk-key-new"><strong>Copy it now. The full key won't show again.</strong>
          <span class="pk-label">Link</span><code id="pkKLink">${esc(link)}</code>
          <span class="pk-label">Key only (for an agent: get_pack with packId ${esc(pack.packId)} and this key)</span><code>${esc(out.key)}</code>
          <div class="pk-row"><button type="button" class="owner-btn owner-btn-primary" id="pkKCopy">${iconSVG('copy', 16)} Copy link</button><button type="button" class="owner-btn" id="pkKCopyKey">Copy key</button></div></div>`;
        $('#pkKCopy').onclick = () => copyText(link, 'Link copied');
        $('#pkKCopyKey').onclick = () => copyText(out.key, 'Key copied');
        $('#pkKLabel').value = '';
        list();
      } catch (err) { toast(err.message, true); }
    });
  });
  view.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-revoke]');
    if (!b) return;
    if (!confirm('Turn this key off? Anyone using it loses access, and file links made with it stop working.')) return;
    try { await act('packShareRevoke', { packId: pack.packId, shareId: b.dataset.revoke }); toast('Key turned off.'); list(); } catch (err) { toast(err.message, true); }
  });
  await list();
}
