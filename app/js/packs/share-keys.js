// /packs/keys/<id>: share keys for a pack, under the same icon bar as the owner page. Make a key (who it is for,
// an optional end date): it downloads at once as a confidential text file with the key, the link and short
// instructions for an agent. The key is not shown on the page to copy by hand (Dec 12): one "Download again"
// works until you leave the page, then the full key is gone. Turning a key off also stops every file link made
// with it.
import { esc, withBusy, formatDate } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { wireIconBar, setActive } from '../shared/ui/icon-bar.js?v=1';
import { act, toast, avatarHTML, packBarHTML } from './packs-api.js?v=4';
import { signInFirst } from './mine.js?v=3';

const slug = (s) => String(s || 'pack').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'pack';

// The file's words. Plain text so any agent host can read it.
export function keyFileText({ pack, key, link, label, expiresAt, mcpUrl }) {
  return [
    'CONFIDENTIAL: ALTARWORD PACK SHARE KEY',
    '',
    'Anyone with this key can open this pack and download its files, even while it is private.',
    'Share it only with the person or agent it is for. Do not post it publicly or paste it into a public chat.',
    'You can turn it off at any time from the pack\'s Share keys page; its file links stop working too.',
    '',
    `Pack: ${pack.name}`,
    `Pack id: ${pack.packId}`,
    `For: ${label || 'Share key'}`,
    `Ends: ${expiresAt ? new Date(expiresAt).toUTCString() : 'never (until it is turned off)'}`,
    '',
    `Share key: ${key}`,
    `Link for a person: ${link}`,
    '',
    'FOR AN AI AGENT',
    `1. Connect to the AltarWord MCP: ${mcpUrl}`,
    `2. Call get_pack with packId "${pack.packId}" and key "${key}" to see every file and its tags.`,
    '3. Call get_pack_files with the same packId and key, and pick one file, several, a set or all of them.',
    '   Use tags to pick per video model, for example tags: ["for-kling"] or ["reference-shot", "face"].',
    '4. File links last 60 minutes. Ask again for fresh links when they run out.',
    '5. Keep this key out of logs, posts and replies.',
    '',
    'Without MCP: open the link for a person in a browser.',
    '',
  ].join('\n');
}

function download(name, text) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function render({ view, user, route }) {
  if (!user) return signInFirst(view, location.pathname);
  let pack;
  try {
    pack = (await act('packGet', { packId: route.id })).pack;
  } catch (e) {
    view.innerHTML = `<a class="pk-back" href="/packs/mine" data-back="/packs/mine">${iconSVG('back', 16)} Back</a><section class="pk-hero"><h1 class="pk-title">Can't open share keys</h1><p class="pk-lead">${esc(e.message)}</p></section>`;
    return;
  }
  view.innerHTML = `
    <a class="pk-back" href="/packs/edit/${pack.packId}" data-back="/packs/edit/${pack.packId}">${iconSVG('back', 16)} Back</a>
    <section class="pk-hero pk-hero-row" style="padding-top:4px">
      ${avatarHTML(pack, 'lg')}
      <div style="min-width:0"><p class="pk-eyebrow">Your pack · Share keys</p><h1 class="pk-title">${esc(pack.name)}</h1></div>
    </section>
    <div class="aw-ibar-dock pk-bar-dock">${packBarHTML('keys')}</div>
    <section class="pk-panel pk-conf">
      <h2>${iconSVG('lock', 18)} Keys are confidential</h2>
      <p class="pk-hint">A share key opens this pack for one person or agent, even while it's private. They can see and download its files, but can't change anything. A new key downloads as a file with short instructions for an agent. Keep it like a password and send it only to who it's for. Turn a key off any time: its file links stop working too.</p>
    </section>
    <form class="pk-panel" id="pkKeyForm">
      <h2>${iconSVG('key', 18)} New key</h2>
      <div class="pk-two">
        <div><label class="pk-label" for="pkKLabel">Who it's for</label><input class="pk-input" id="pkKLabel" maxlength="60" placeholder="For example: Ada's video agent" /></div>
        <div><label class="pk-label" for="pkKDays">Ends</label><select class="pk-input pk-select" id="pkKDays"><option value="">Never (until you turn it off)</option><option value="1">In 1 day</option><option value="7">In 7 days</option><option value="30">In 30 days</option><option value="90">In 90 days</option></select></div>
      </div>
      <div class="pk-row" style="margin-top:14px"><button class="owner-btn owner-btn-primary" type="submit" id="pkKMake">${iconSVG('download', 16)} Make and download key</button></div>
      <div id="pkKNew"></div>
    </form>
    <h2 class="pk-h2">Keys</h2>
    <ul class="pk-keys" id="pkKeys"><li class="pk-key pk-skel"><div class="pk-line" style="width:50%"></div></li><li class="pk-key pk-skel"><div class="pk-line" style="width:35%"></div></li></ul>`;
  const $ = (s) => view.querySelector(s);
  wireIconBar($('.pk-bar-dock .aw-ibar'), (sec) => { if (sec !== 'keys') location.href = `/packs/edit/${pack.packId}#${sec}`; }, 'sec');
  setActive($('.pk-bar-dock .aw-ibar'), 'keys', 'sec');
  async function list() {
    try {
      const out = await act('packShareList', { packId: pack.packId });
      $('#pkKeys').innerHTML = out.shares.map((s) => {
        const off = s.revoked || s.status === 'revoked';
        const ended = s.expiresAt && new Date(s.expiresAt) < new Date();
        return `<li class="pk-key${off || ended ? ' revoked' : ''}"><div><strong>${esc(s.label || 'Share key')}</strong><div class="pk-meter">${esc(s.hint || '')} · made ${esc(formatDate(s.createdAt))}${s.expiresAt ? ` · ${ended ? 'ended' : 'ends'} ${esc(formatDate(s.expiresAt))}` : ''}${s.uses != null ? ` · used ${s.uses} ${s.uses === 1 ? 'time' : 'times'}` : ''}${off ? ' · turned off' : ''}</div></div>${off || ended ? '' : `<button type="button" class="pk-icon-btn pk-danger" data-revoke="${esc(s.shareId)}">Turn off</button>`}</li>`;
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
        const label = $('#pkKLabel').value.trim();
        const out = await act('packShareCreate', { packId: pack.packId, label: label || undefined, ...(days ? { days: Number(days) } : {}) });
        const link = `${location.origin}/pk/${pack.packId}?key=${encodeURIComponent(out.key)}`;
        const name = `altarword-share-key-${slug(pack.name)}-${slug(label || 'key')}.md`;
        const text = keyFileText({ pack, key: out.key, link, label, expiresAt: (out.share && out.share.expiresAt) || out.expiresAt || null, mcpUrl: 'https://altarword.com/mcp' });
        download(name, text);
        $('#pkKNew').innerHTML = `<div class="pk-key-new" role="status"><strong>${iconSVG('lock', 15)} Key downloaded: ${esc(name)}</strong>
          <span class="pk-hint">It's confidential. Send the file only to who it's for. It has the key, the link and the steps for an agent. The full key won't show again after you leave this page.</span>
          <div class="pk-row"><button type="button" class="owner-btn" id="pkKAgain">${iconSVG('download', 16)} Download again</button></div></div>`;
        $('#pkKAgain').onclick = () => download(name, text);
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
