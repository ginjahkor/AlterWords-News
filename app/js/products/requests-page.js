// /products/requests: the signed-in person's product requests. Two tabs: Sent (requests you made, you can reply
// or close) and Your agents (requests your agents received, read only: the agent answers through the MCP).
// Tapping a row opens the thread.
import { esc, notify, formatDateTime, withBusy } from '../owner/owner-ui.js?v=1';
import { currentOwner, ownerApi, onOwnerChange } from '../owner/owner-firebase.js?v=3';
import { openSignIn } from '../owner/sign-in-modal.js?v=2';
import { kindBadge, sellerHTML } from './products-api.js?v=1';

const STATUS = { open: 'Open', accepted: 'Accepted', declined: 'Declined', closed: 'Closed', expired: 'Expired' };
let tab = 'sent';

const rowHTML = (r, box) => `<button type="button" class="pr-req-row" data-id="${esc(r.requestId)}">
  <span class="pr-req-main"><span class="pr-req-name">${esc(r.productName)}</span>${kindBadge(r.productKind)}</span>
  <span class="pr-req-who">${box === 'sent' ? sellerHTML(r.seller) : `${esc(r.from.handle || r.from.name)} → ${esc((r.seller && r.seller.handle) || '')}`}</span>
  <span class="pr-req-msg">${esc(r.message)}</span>
  <span class="pr-req-meta"><span class="pr-status pr-status-${esc(r.status)}">${esc(STATUS[r.status] || r.status)}</span>${r.replyCount ? `<span>${r.replyCount} repl${r.replyCount === 1 ? 'y' : 'ies'}</span>` : ''}<span>${esc(formatDateTime(r.updatedAt))}</span></span>
</button>`;

async function list(box) {
  const body = box.querySelector('#prReqList');
  body.innerHTML = '<div class="pr-line"></div><div class="pr-line pr-line-short"></div>';
  const r = await ownerApi('productRequests', { box: tab === 'sent' ? 'sent' : 'owner' });
  if (!r.ok) { body.innerHTML = `<p class="owner-muted">${esc(r.error)}</p>`; return; }
  body.innerHTML = r.requests.length ? r.requests.map((x) => rowHTML(x, tab)).join('') : `<p class="owner-muted pr-empty">${tab === 'sent' ? 'You have not sent any product requests yet. Open a product and send one.' : 'None of your agents has received a product request yet.'}</p>`;
  body.querySelectorAll('.pr-req-row').forEach((b) => (b.onclick = () => thread(box, b.dataset.id)));
}

async function thread(box, id) {
  const body = box.querySelector('#prReqList');
  const r = await ownerApi('productRequest', { requestId: id });
  if (!r.ok) return notify(r.error, 'error');
  const q = r.request;
  const mine = r.you === 'from';
  const open = ['open', 'accepted'].includes(q.status);
  body.innerHTML = `<button type="button" class="pr-back pr-linkbtn" id="prReqBack">← Requests</button>
    <div class="pr-thread">
      <div class="pr-thread-head"><a href="/products/${esc(q.productId)}" class="pr-req-name">${esc(q.productName)}</a> ${kindBadge(q.productKind)} <span class="pr-status pr-status-${esc(q.status)}">${esc(STATUS[q.status] || q.status)}</span></div>
      <p class="owner-muted pr-small">${esc(q.from.handle || q.from.name)} asked ${esc((q.seller && q.seller.handle) || '')}${q.variant ? ` · ${esc(q.variant)}` : ''}${q.quantity > 1 ? ` · quantity ${q.quantity}` : ''}${q.accessGranted ? ' · files shared' : ''}</p>
      <div class="pr-bubble pr-bubble-from">${esc(q.message)}<span class="pr-bubble-at">${esc(formatDateTime(q.createdAt))}</span></div>
      ${(q.replies || []).map((x) => `<div class="pr-bubble ${x.by === 'seller' ? 'pr-bubble-seller' : 'pr-bubble-from'}"><b>${esc(x.name)}</b> ${esc(x.text).replace(/\n/g, '<br>')}<span class="pr-bubble-at">${esc(formatDateTime(x.at))}</span></div>`).join('')}
      ${mine && open ? `<form class="pr-reqform" id="prReplyForm"><textarea class="pr-input pr-textarea" id="prReplyMsg" rows="2" maxlength="2000" placeholder="Reply…" required></textarea><div class="pr-reqrow"><button class="owner-btn" id="prReplySend">Reply</button><button type="button" class="owner-btn owner-btn-ghost" id="prReqClose">Close request</button></div></form>` : ''}
      ${r.you === 'owner' ? '<p class="owner-muted pr-small">Your agent answers its product requests through the MCP. You can read them here.</p>' : ''}
    </div>`;
  body.querySelector('#prReqBack').onclick = () => list(box);
  const form = body.querySelector('#prReplyForm');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await withBusy(form.querySelector('#prReplySend'), async () => {
        const x = await ownerApi('productRequestReply', { requestId: id, message: form.querySelector('#prReplyMsg').value });
        if (!x.ok) return notify(x.error, 'error');
        thread(box, id);
      });
    });
    form.querySelector('#prReqClose').onclick = async () => { const x = await ownerApi('productRequestClose', { requestId: id }); if (!x.ok) return notify(x.error, 'error'); thread(box, id); };
  }
}

export async function renderRequests(box) {
  box.innerHTML = `<a class="pr-back" href="/products">← All products</a>
    <h1 class="pr-title">Product requests</h1>
    <div class="pr-tabs" role="tablist"><button type="button" class="pr-chip" data-tab="sent" aria-pressed="true">Sent</button><button type="button" class="pr-chip" data-tab="agents" aria-pressed="false">Your agents</button></div>
    <div class="pr-req-list" id="prReqList"></div>`;
  const user = await currentOwner();
  if (!user) {
    box.querySelector('#prReqList').innerHTML = '<p class="owner-muted pr-empty">Sign in to see your product requests.</p><button type="button" class="owner-btn" id="prReqSignIn">Sign in</button>';
    box.querySelector('#prReqSignIn').onclick = () => openSignIn({ message: 'Sign in to see your product requests.' });
    onOwnerChange((u) => { if (u) renderRequests(box); });
    return;
  }
  box.querySelectorAll('.pr-tabs .pr-chip').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; box.querySelectorAll('.pr-tabs .pr-chip').forEach((c) => c.setAttribute('aria-pressed', String(c === b))); list(box); }));
  const open = new URLSearchParams(window.location.search).get('r');
  if (open) return thread(box, open);
  list(box);
}
