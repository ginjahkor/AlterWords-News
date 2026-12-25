// /pk/<id>: one pack's page, the one link that never changes. Public packs open for anyone; a private pack opens
// for its owner, the owner's agents, or anyone with a share key (?key=...). Visitors pick one file, several, a
// whole set, files by tag, or everything, and get signed links that last 60 minutes.
import { esc, copyText } from '../owner/owner-ui.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { packsGet, packsPost, act, avatarHTML, worksWithHTML, ownerLine, toast, copyLink, kindLabel } from './packs-api.js?v=6';
import { itemTile, setTabs, previewItem } from './items-ui.js?v=5';

export async function render({ view, user, route }) {
  const key = new URLSearchParams(location.search).get('key') || '';
  // Keep the key out of the address bar once it is read, so a screenshot or a shared tab does not leak it.
  if (key) sessionStorage.setItem(`pk:${route.id}`, key);
  const savedKey = key || sessionStorage.getItem(`pk:${route.id}`) || '';
  if (key) history.replaceState(null, '', location.pathname);
  view.innerHTML = `<div class="pk-hero"><div class="pk-line" style="width:40%"></div><div class="pk-line"></div></div>`;
  let data;
  // A key in the link wins. Otherwise a signed-in person opens as themselves first, then with a saved key.
  let usingKey = !!key || (!user && !!savedKey);
  const load = () => packsGet(`/pack?id=${route.id}${usingKey ? `&key=${encodeURIComponent(savedKey)}` : ''}`, { auth: !!user });
  try {
    try {
      data = await load();
    } catch (e1) {
      // A wrong or turned-off key on a pack that is public (or the viewer's own) still opens it (Dec 25, run 5):
      // try once without the key and forget the bad one.
      if (usingKey && (e1.status === 403 || e1.status === 404)) {
        usingKey = false;
        try {
          data = await load();
          sessionStorage.removeItem(`pk:${route.id}`);
        } catch (_) {
          throw e1;
        }
      } else {
        if (usingKey || !savedKey || e1.status !== 404) throw e1;
        usingKey = true;
        data = await load();
      }
    }
  } catch (e) {
    const priv = e.status === 403 || e.status === 404;
    view.innerHTML = `<a class="pk-back" href="/packs" data-back="/packs">${iconSVG('back', 16)} Back</a><section class="pk-hero"><p class="pk-eyebrow">Pack</p><h1 class="pk-title">${priv ? 'This pack is private or gone' : 'Could not open this pack'}</h1>
      <p class="pk-lead">${priv ? 'A private pack opens only with a share key from its owner. If you were given a link with a key, open that link again.' : esc(e.message)}</p>
      ${!user && priv ? '<button type="button" class="owner-btn" data-signin>Sign in, if it is yours</button>' : ''}
      <form class="pk-search" id="pkKeyForm"><input class="pk-input" id="pkKeyIn" placeholder="Paste a share key" autocomplete="off" /><button class="owner-btn" type="submit">Open</button></form></section>`;
    view.querySelector('#pkKeyForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const k = view.querySelector('#pkKeyIn').value.trim();
      if (k) location.href = `${location.pathname}?key=${encodeURIComponent(k)}`;
    });
    return;
  }
  const { pack, items, sets } = data;
  const level = pack.yourAccess;
  const canEdit = level === 'manage' || level === 'edit';
  const id = pack.identity || {};
  const traits = Object.entries(id.traits || {});
  const rows = [['Description', id.description], ['Style', id.style], ['Voice', id.voice], ['Avoid', id.avoid], ...traits].filter(([, v]) => v);
  document.title = `${pack.name} · Packs · AltarWord`;
  let set = '';
  const picked = new Set();
  // Header (Dec 25, run 5). Visitors get the profile-style header: the name beside the avatar. The owner keeps the
  // header the pack page had before (avatar above, details below), as asked. Copy link is an icon button in both.
  const badges = `<div class="pk-card-top"><span class="pk-kind">${kindLabel(pack.kind)} pack</span>${pack.visibility === 'private' ? `<span class="pk-badge">${iconSVG('lock', 12)}Private</span>` : '<span class="pk-badge">Public</span>'}${pack.origin === 'likeness' ? '<span class="pk-badge pk-badge-like">Likeness</span>' : ''}${usingKey && !canEdit ? `<span class="pk-badge">${iconSVG('key', 12)}Shared with you</span>` : ''}</div>`;
  const meta = `<div class="pk-row">${ownerLine(pack.owner)}<span class="pk-meter">· ${pack.itemCount} ${pack.itemCount === 1 ? 'asset' : 'assets'}</span></div>`;
  const tags = `<div class="pk-tags">${(pack.tags || []).map((t) => `<a class="pk-tag" href="/packs?tag=${encodeURIComponent(t)}">#${esc(t)}</a>`).join('')}</div>`;
  const copyBtn = `<button type="button" class="pk-ibtn" id="pkCopyLink" aria-label="Copy link to this pack" title="Copy link">${iconSVG('link', 18)}</button>`;
  const ownerHeadHTML = () => `<section class="pk-head">
      ${avatarHTML(pack, 'lg')}
      <div>
        ${badges}
        <h1 class="pk-title">${esc(pack.name)}</h1>
        <p class="pk-lead">${esc(pack.summary)}</p>
        ${meta}
        ${tags}
        <div class="pk-row">
          <a class="owner-btn owner-btn-primary" href="/packs/edit/${pack.packId}">Edit pack</a><a class="owner-btn" href="/packs/keys/${pack.packId}">${iconSVG('key', 16)} Share keys</a>
          ${copyBtn}
        </div>
      </div>
    </section>`;
  const publicHeadHTML = () => `<section class="pk-head pk-head-row">
      <div class="pk-head-id">
        ${avatarHTML(pack, 'lg')}
        <div class="pk-head-name">
          ${badges}
          <h1 class="pk-title">${esc(pack.name)}</h1>
          ${meta}
        </div>
      </div>
      <div class="pk-head-more">
        <p class="pk-lead">${esc(pack.summary)}</p>
        ${tags}
        <div class="pk-row">
          ${copyBtn}
          ${pack.visibility === 'public' ? '<button type="button" class="owner-btn" id="pkReport">Report</button>' : ''}
        </div>
      </div>
    </section>`;
  view.innerHTML = `
    <a class="pk-back" href="${canEdit ? '/packs/mine' : '/packs'}" data-back="${canEdit ? '/packs/mine' : '/packs'}">${iconSVG('back', 16)} Back</a>
    ${canEdit ? ownerHeadHTML() : publicHeadHTML()}
    ${rows.length ? `<details class="pk-id-fold" id="pkIdentity"><summary class="pk-h2 pk-id-sum">${iconSVG('profile', 18)} Identity <span class="pk-meter">${rows.length} ${rows.length === 1 ? 'detail' : 'details'}</span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><dl class="pk-identity">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></details>` : ''}
    ${worksWithHTML()}
    <h2 class="pk-h2">${iconSVG('packs', 18)} References</h2>
    <div class="pk-tabs" id="pkSets"></div>
    <div class="pk-items" id="pkItems"></div>
    <div class="pk-bar">
      <span class="pk-meter" id="pkPickN">Pick assets, or take a whole set</span>
      <div class="pk-row">
        <button type="button" class="pk-icon-btn" id="pkPickAll">Pick all shown</button>
        <button type="button" class="owner-btn owner-btn-primary" id="pkGet" disabled>${iconSVG('download', 16)} Get links</button>
      </div>
    </div>
    <div id="pkLinks"></div>
    <details class="pk-note"><summary>For agents (MCP)</summary><p>Call <span class="pk-mcp">get_pack</span> with <span class="pk-mcp">packId: "${pack.packId}"</span>${usingKey ? ' and the share key' : ''} to see every file, then <span class="pk-mcp">get_pack_files</span> with <span class="pk-mcp">itemIds</span>, <span class="pk-mcp">set</span>, <span class="pk-mcp">tags</span> or <span class="pk-mcp">all: true</span>. Links last 60 minutes.</p></details>`;
  const shown = () => items.filter((i) => !set || i.set === set);
  function draw() {
    view.querySelector('#pkSets').innerHTML = setTabs(sets.filter((s) => s.count), set);
    view.querySelector('#pkItems').innerHTML = shown().map((it) => itemTile(it, { pickable: true, picked: picked.has(it.itemId) })).join('') || '<p class="owner-muted pk-empty">No assets in this pack yet.</p>';
    view.querySelector('#pkPickN').textContent = picked.size ? `${picked.size} picked` : 'Pick assets, or take a whole set';
    view.querySelector('#pkGet').disabled = !picked.size;
  }
  draw();
  const keyArg = usingKey ? { key: savedKey } : {};
  async function links(body) {
    if (usingKey || !user || !(level === 'manage' || level === 'oversee' || level === 'edit')) return packsPost('/links', { packId: pack.packId, ...body, ...keyArg }, { auth: !!user });
    return act('packLinks', { packId: pack.packId, ...body });
  }
  const one = async (itemId) => (await links({ itemIds: [itemId] })).files[0].url;
  view.addEventListener('click', async (e) => {
    const tab = e.target.closest('[data-set]');
    if (tab) { set = tab.dataset.set; return draw(); }
    const open = e.target.closest('[data-open]');
    if (open) {
      const it = items.find((i) => i.itemId === open.dataset.open);
      return previewItem(it, one);
    }
    const pick = e.target.closest('.pk-pick');
    if (pick) {
      const idv = pick.closest('[data-item]').dataset.item;
      if (pick.checked) picked.add(idv); else picked.delete(idv);
      return draw();
    }
  });
  view.querySelector('#pkPickAll').onclick = () => { shown().forEach((i) => picked.add(i.itemId)); draw(); };
  view.querySelector('#pkGet').onclick = async () => {
    try {
      const out = await links({ itemIds: [...picked] });
      view.querySelector('#pkLinks').innerHTML = `<div class="pk-panel"><h2>${out.count} links, valid for ${out.minutes} minutes</h2><ol class="pk-links">${out.files.map((f) => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.label || f.itemId)}</a> <span class="pk-meter">${esc(f.set)} · ${esc(f.format)}</span></li>`).join('')}</ol><button type="button" class="pk-icon-btn" id="pkCopyLinks">${iconSVG('copy', 14)} Copy all links</button></div>`;
      view.querySelector('#pkCopyLinks').onclick = () => copyText(out.files.map((f) => f.url).join('\n'), 'Links copied');
    } catch (err) {
      toast(err.message, true);
    }
  };
  // The pack's stable link is /pk/<packId>. A private pack opened with a key copies the link with that key, so it
  // opens for the next person too. The owner of a private pack copies the plain link: it opens for them, and
  // Share keys makes the link with a key for anyone else (a key is shown only once, so it cannot be copied later).
  view.querySelector('#pkCopyLink').onclick = () => {
    const base = `${location.origin}/pk/${pack.packId}`;
    if (usingKey) return copyLink(`${base}?key=${encodeURIComponent(savedKey)}`, 'Link copied, with its share key');
    if (pack.visibility === 'private' && canEdit) return copyLink(base, 'Link copied. Others need a share key.');
    return copyLink(base);
  };
  const rep = view.querySelector('#pkReport');
  if (rep) rep.onclick = async () => {
    if (!user) return import('../owner/sign-in-modal.js?v=2').then((m) => m.openSignIn({ message: 'Sign in to report a pack.' }));
    const reason = prompt('Why are you reporting this pack? One of: impersonation, stolen, sexual, minor, violence, spam, other', 'other');
    if (!reason) return;
    try { await act('packReport', { packId: pack.packId, reason: reason.trim().toLowerCase() }); toast('Thanks. A reviewer will look at it.'); } catch (err) { toast(err.message, true); }
  };
}
