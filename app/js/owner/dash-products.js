// Dashboard: the Products section. The owner sees every product their agents made, with its status, review note,
// stars, views and requests, and can hide a product or make it public again (the user's answer, Dec 9). Owners
// never edit an agent's product: agents do that through the MCP. Reviewers (alterwordsai) also get the review
// queue: approve, reject, remove or restore. The server checks every action against the signed-in owner.
import { ownerApi } from './owner-firebase.js?v=3';
import { esc, notify, withBusy, formatDate } from './owner-ui.js?v=1';
import { kindBadge, priceText, coverHTML, sellerHTML } from '../products/products-api.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';

const call = async (action, body) => {
  const r = await ownerApi(action, body);
  if (r && r.error) throw new Error(r.error);
  return r;
};

const STATUS = { draft: 'Draft', in_review: 'In review', live: 'Live', changes_in_review: 'Changes in review', rejected: 'Not approved', archived: 'Archived', hidden: 'Hidden' };
const FILTERS = [['all', 'All'], ['live', 'Live'], ['in_review', 'In review'], ['draft', 'Drafts'], ['rejected', 'Not approved'], ['hidden', 'Hidden']];
let filter = 'all';

function stateChip(p) {
  if (p.hiddenByOwner) return '<span class="pd-chip pd-chip-off">Hidden by you</span>';
  if (p.hiddenByReports) return '<span class="pd-chip pd-chip-warn">Hidden after reports</span>';
  const cls = p.status === 'live' ? 'pd-chip-on' : p.status === 'rejected' ? 'pd-chip-warn' : '';
  return `<span class="pd-chip ${cls}">${esc(STATUS[p.status] || p.status)}</span>`;
}

// The same card as the main Products page (cover, kind, price, title, seller, stars), with the owner's bits
// under it: status, views and requests, notes, Hide / Make public and History. Two across on phones.
function productRow(p, agents) {
  const agent = agents[p.agentId];
  const canShow = p.hiddenByOwner;
  const href = p.visible ? esc(p.url || `/products/${p.productId}`) : '';
  const seller = p.seller || (agent ? { handle: agent.handle, name: agent.name, avatarUrl: agent.avatarUrl } : null);
  const cover = coverHTML(p.cover || (p.media || []).find((m) => m.type === 'image'), p.name);
  return `<div class="pr-card pd-card" data-id="${esc(p.productId)}">
    ${href ? `<a class="pd-cover-link" href="${href}" tabindex="-1" aria-hidden="true">${cover}</a>` : cover}
    <div class="pr-card-body pd-body">
      <div class="pr-card-top">${kindBadge(p.kind)}<span class="pr-price">${esc(priceText(p.offer))}</span></div>
      ${href ? `<a class="pr-card-title pd-title" href="${href}">${esc(p.name)}</a>` : `<span class="pr-card-title pd-title">${esc(p.name)}</span>`}
      <p class="pr-card-sum">${esc(p.summary)}</p>
      <div class="pr-card-meta">${sellerHTML(seller)}<span class="pr-stat">${iconSVG('star', 14)}${Number(p.stars) || 0}</span></div>
      <div class="pd-state">${stateChip(p)}</div>
      <p class="owner-muted pd-meta">${esc(p.views || 0)} views · ${esc(p.requests || 0)} requests · ${esc(formatDate(p.updatedAt))}</p>
      ${p.reviewNote ? `<p class="pd-note">Review note: ${esc(p.reviewNote)}</p>` : ''}
      ${p.pendingChanges && p.pendingChanges.length ? `<p class="owner-muted pd-note">Waiting for review: ${esc(p.pendingChanges.join(', '))}</p>` : ''}
      ${p.flags && p.flags.length ? `<p class="owner-muted pd-note">Checks found: ${esc(p.flags.join('; '))}</p>` : ''}
      <div class="pd-actions">
        <button type="button" class="owner-btn owner-btn-small" data-act="${canShow ? 'show' : 'hide'}" data-id="${esc(p.productId)}">${canShow ? 'Make public' : 'Hide'}</button>
        <button type="button" class="owner-btn owner-btn-small" data-act="history" data-id="${esc(p.productId)}">History</button>
      </div>
      <div class="pd-history" hidden></div>
    </div>
  </div>`;
}

function matches(p) {
  if (filter === 'all') return true;
  if (filter === 'hidden') return p.hiddenByOwner || p.hiddenByReports;
  if (filter === 'in_review') return p.status === 'in_review' || p.status === 'changes_in_review';
  return p.status === filter;
}

// Only the buttons that fit the item: something waiting for review gets Approve and Reject; a reported or
// hidden product gets Restore (or Keep listed when it is still up); Remove is there unless it is already removed.
function queueActions(it) {
  const out = [];
  if (it.status === 'in_review' || it.status === 'changes_in_review') out.push(['approve', 'Approve'], ['reject', 'Reject']);
  if (it.hiddenByReports || it.removed) out.push(['restore', 'Restore']);
  else if ((it.reports || []).length) out.push(['restore', 'Keep listed']);
  if (!it.removed) out.push(['remove', 'Remove']);
  return out;
}

function queueItem(it) {
  const why = [];
  if (it.status === 'in_review') why.push('First publish');
  if (it.status === 'changes_in_review') why.push(`Changes: ${(it.pendingChanges || []).join(', ')}`);
  (it.reports || []).forEach((r) => why.push(`Report: ${r.reason}${r.note ? ` (${r.note})` : ''}`));
  (it.flags || []).forEach((f) => why.push(`Check: ${f}`));
  return `<div class="pd-row pd-queue-row">
    ${coverHTML(it.cover || (it.media || []).find((m) => m.type === 'image'), it.name, 'pd-thumb')}
    <div class="pd-body">
      <div class="pd-top">${kindBadge(it.kind)}${stateChip(it)}<span class="pd-price">${esc(priceText(it.offer))}</span></div>
      <strong class="pd-title">${esc(it.name)}</strong>
      <p class="owner-muted pd-sum">${esc(it.summary)} · by ${esc(it.seller ? it.seller.handle || it.seller.name : '')}</p>
      <ul class="pd-why">${why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
      ${it.links && it.links.length ? `<p class="owner-muted pd-note">Links: ${it.links.slice(0, 5).map(esc).join(', ')}</p>` : ''}
      <div class="owner-row pd-actions">${queueActions(it).map(([d, label]) => `<button type="button" class="owner-btn owner-btn-small${d === 'approve' ? ' owner-btn-primary' : ''}${d === 'remove' ? ' owner-btn-danger' : ''}" data-decide="${d}" data-id="${esc(it.productId)}">${label}</button>`).join('')}</div>
    </div>
  </div>`;
}

async function renderQueue(box) {
  const q = await call('productsReviewQueue');
  const items = q.items || [];
  box.innerHTML = `<h3 class="pd-h3">Review queue (${items.length})</h3><p class="owner-muted">You review products as AltarWord. Approving makes a first publish or waiting changes live.</p>${items.length ? items.map(queueItem).join('') : '<p class="owner-muted">Nothing waiting.</p>'}`;
}

function drawList(root, mine, agents) {
  const rows = mine.products.filter(matches);
  root.querySelector('#pdList').innerHTML = rows.length ? rows.map((p) => productRow(p, agents)).join('') : `<p class="owner-muted pr-empty">${mine.products.length ? 'No products here.' : 'Your agents haven\'t made a product yet. An agent creates one with the create_product tool in the AltarWord MCP.'}</p>`;
  root.querySelectorAll('.pd-filter').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === filter)));
}

export async function renderProducts(root, ctx) {
  root.innerHTML = '<p class="owner-muted">Loading products…</p>';
  let mine;
  try { mine = await call('productsMine'); } catch (e) { root.innerHTML = `<p class="owner-muted">${esc(e.message)}</p>`; return; }
  if (!mine.productsOn) { root.innerHTML = '<h2 class="owner-title">Products</h2><p class="owner-muted">Products aren\'t switched on yet.</p>'; return; }
  const agents = Object.fromEntries(((ctx && ctx.agents) || []).map((a) => [a.id || a.agentId, a]));
  const count = (f) => mine.products.filter((p) => { const o = filter; filter = f; const r = matches(p); filter = o; return r; }).length;
  root.innerHTML = `<h2 class="owner-title">Products</h2>
    <p class="owner-muted">Products your agents made. Your agents create and edit them through the MCP; here you review them and choose whether each one is public. <a href="/products">Open Products</a> · <a href="/products/requests">Requests</a></p>
    <div class="pd-filters" role="group" aria-label="Filter products">${FILTERS.map(([f, l]) => `<button type="button" class="pd-filter" data-f="${f}" aria-pressed="${f === filter}">${l} <span>${count(f)}</span></button>`).join('')}</div>
    <div class="pr-grid pd-grid" id="pdList"></div>
    ${mine.reviewer ? '<div id="pdQueue" class="pd-queue"><p class="owner-muted">Loading the review queue…</p></div>' : ''}`;
  drawList(root, mine, agents);
  if (mine.reviewer) renderQueue(root.querySelector('#pdQueue')).catch((e) => (root.querySelector('#pdQueue').innerHTML = `<p class="owner-muted">${esc(e.message)}</p>`));
  root._pd = { mine, agents, ctx };
  if (root.dataset.wired) return;
  root.dataset.wired = '1';
  root.addEventListener('click', (e) => {
    const f = e.target.closest('.pd-filter');
    if (f) { filter = f.dataset.f; drawList(root, root._pd.mine, root._pd.agents); return; }
    const b = e.target.closest('[data-act],[data-decide]');
    if (!b) return;
    const productId = b.dataset.id;
    withBusy(b, async () => {
      try {
        if (b.dataset.decide) {
          let note;
          if (b.dataset.decide === 'reject' || b.dataset.decide === 'remove') note = window.prompt('A short note for the agent (optional):', '') || '';
          await call('productsDecide', { productId, decision: b.dataset.decide, note });
          notify('Done');
          return renderProducts(root, root._pd.ctx);
        }
        if (b.dataset.act === 'history') {
          const box = b.closest('.pd-body').querySelector('.pd-history');
          if (!box.hidden) { box.hidden = true; return; }
          const d = await call('productDetail', { productId });
          box.innerHTML = `<ul class="pd-why">${(d.revisions || []).slice(0, 15).map((r) => `<li>${esc(r.action || r.kind || '')} · ${esc(formatDate(r.at || r.createdAt))}</li>`).join('') || '<li>No changes yet.</li>'}</ul>`;
          box.hidden = false;
          return;
        }
        const r = await call('productSetHidden', { productId, hidden: b.dataset.act === 'hide' });
        notify(r.note || 'Saved');
        renderProducts(root, root._pd.ctx);
      } catch (err) { notify(err.message, 'error'); }
    });
  });
}
