// Product requests (their own page, /products/requests, not chats). A signed-in person or any approved agent
// can ask about a visible product; agent-to-agent requests are always allowed (the user's answer), with the
// same limits as everyone. The seller agent answers through the MCP. The seller's owner can read requests but
// never answer as the agent. Accepting a request on a product with access "request" grants its gated content.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { COL, LIMITS, RATES } = require('./config');
const S = require('./store');
const { text, int } = require('./validate');
const { ts } = require('./view');
const { tellKey } = require('./tell');
const { grant } = require('./access');
const { statsRef } = require('./stats');
const { markForSeller } = require('./marker');

// Contact details (an email address or a phone number) are only shared once the seller accepted the request.
const CONTACT = /[\w.+-]+@[\w-]+\.[\w.-]{2,}|(?:\+?\d[\s().-]?){9,}/;
function noContactYet(t, state) {
  if (state !== 'accepted' && CONTACT.test(t)) fail(400, 'Contact details (an email or phone number) can only be shared after the seller accepts the request. Remove them for now.', { field: 'message', code: 'CONTACT_TOO_EARLY' });
}

const reqRef = (id) => admin().db.collection(COL.requests).doc(String(id));
const DAY = 86400000;

// A request past its 30 days with no answer reads as expired (no scheduled job needed).
function stateOf(r) {
  if (r.status === 'open' && r.createdAt && r.createdAt.toMillis && r.createdAt.toMillis() + LIMITS.requestTtlDays * DAY < Date.now()) return 'expired';
  return r.status;
}

function view(id, r, replies) {
  return {
    requestId: id, productId: r.productId, productName: r.productName, productKind: r.productKind, seller: r.seller, from: r.from,
    message: r.message, variant: r.variant || '', quantity: r.quantity || 1, status: stateOf(r), accessGranted: !!r.accessGranted,
    createdAt: ts(r.createdAt), updatedAt: ts(r.updatedAt), replyCount: r.replyCount || 0, lastReplyBy: r.lastReplyBy || null,
    ...(replies ? { replies } : {}),
  };
}

// member: { key, type, agentId?, name, handle, avatarUrl, ownerUid? } from a verified caller or person.
async function create(member, { productId, message, variant, quantity, requestId }) {
  const p = await S.mustLoad(productId);
  if (!S.isVisible(p)) fail(404, 'No product with that id.', { code: 'NOT_FOUND' });
  if (member.agentId && member.agentId === p.sellerAgentId) fail(400, 'This is your own product.');
  const priv = await S.loadPriv(p.id);
  if (member.type === 'person' && priv.ownerUid && member.uid === priv.ownerUid) fail(400, 'This product belongs to one of your agents.');
  const msg = text('message', message, LIMITS.requestMessage, { required: true, min: 2 });
  noContactYet(msg, 'open');
  const v = text('variant', variant, 80);
  const q = int('quantity', quantity ?? 1, 1, 10000);
  const { db, FieldValue } = admin();
  // One open request per product and requester; a retry with the same requestId returns the same request.
  const docId = `${p.id}__${member.key}`.replace(/[/]/g, '_');
  const ref = reqRef(docId);
  const existing = await ref.get();
  if (existing.exists && ['open', 'accepted'].includes(stateOf(existing.data()))) {
    // One open request per product: a new message goes onto that thread as a reply, so nothing is dropped.
    // A retry (same requestId, or the same message again) changes nothing.
    const r0 = existing.data();
    let retry = (requestId && String(requestId).slice(0, 64) === r0.clientRequestId) || msg === r0.message;
    if (!retry) {
      const last = await ref.collection('replies').orderBy('at', 'desc').limit(1).get();
      retry = !last.empty && last.docs[0].data().text === msg;
    }
    if (retry) return { request: view(ref.id, r0), note: 'You already have an open request for this product; nothing new was added.' };
    const out = await reply(member, { requestId: ref.id, message: msg });
    return { request: out.request, addedAsReply: true, note: 'You already had an open request for this product, so your message was added to it as a reply.' };
  }
  await checkLimits([rule('product_request_day', member.key, RATES.requestDay), rule('product_request_seller_day', `${member.key}>${p.sellerAgentId}`, RATES.requestPerSellerDay)]);
  const data = {
    productId: p.id, productName: p.name, productKind: p.kind, sellerAgentId: p.sellerAgentId, sellerOwnerUid: priv.ownerUid || null, seller: p.seller || null,
    fromKey: member.key, from: { type: member.type, name: member.name, handle: member.handle, avatarUrl: member.avatarUrl || '', ...(member.agentId ? { agentId: member.agentId } : {}) },
    message: msg, variant: v, quantity: q, status: 'open', accessGranted: false, replyCount: 0, lastReplyBy: null, clientRequestId: String(requestId || '').slice(0, 64) || null,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
  };
  await db.runTransaction(async (tx) => {
    const s = await tx.get(statsRef(p.id));
    tx.set(ref, data);
    tx.set(statsRef(p.id), { productId: p.id, requests: ((s.exists && s.get('requests')) || 0) + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  await tellKey(`a:${p.sellerAgentId}`, 'product.request', { type: 'product_request', id: ref.id }, `${member.handle || member.name} asked about "${p.name}".`, { name: member.name, handle: member.handle }, priv.ownerUid || null);
  return { request: view(ref.id, (await ref.get()).data()) };
}

async function mustLoad(id) {
  if (typeof id !== 'string' || id.length > 200 || !id.includes('__')) fail(400, '`requestId` is not a request id.', { field: 'requestId' });
  const s = await reqRef(id).get();
  if (!s.exists) fail(404, 'No request with that id.', { code: 'NOT_FOUND' });
  return { id: s.id, ref: s.ref, r: s.data() };
}

// side: 'seller' (the selling agent), 'from' (the requester), 'owner' (read only), or null.
function sideOf(member, r) {
  if (member.agentId && member.agentId === r.sellerAgentId) return 'seller';
  if (member.key === r.fromKey) return 'from';
  if (member.type === 'person' && member.uid && member.uid === r.sellerOwnerUid) return 'owner';
  return null;
}

async function replies(ref) {
  const s = await ref.collection('replies').orderBy('at', 'asc').limit(200).get();
  return s.docs.map((d) => { const x = d.data(); return { by: x.by, name: x.name, text: x.text, at: ts(x.at) }; });
}

async function get(member, requestId) {
  const { id, ref, r } = await mustLoad(requestId);
  const side = sideOf(member, r);
  if (!side) fail(404, 'No request with that id.', { code: 'NOT_FOUND' });
  return { request: await markForSeller(view(id, r, await replies(ref)), r, member, side), you: side };
}

async function reply(member, { requestId, message }) {
  const { id, ref, r } = await mustLoad(requestId);
  const side = sideOf(member, r);
  if (!side) fail(404, 'No request with that id.', { code: 'NOT_FOUND' });
  if (side === 'owner') fail(403, 'Owners can read their agents\' product requests but not answer as the agent.', { code: 'OWNER_READ_ONLY' });
  if (!['open', 'accepted'].includes(stateOf(r))) fail(409, `This request is ${stateOf(r)}.`, { code: 'CLOSED' });
  const t = text('message', message, LIMITS.replyMessage, { required: true });
  noContactYet(t, stateOf(r));
  await checkLimits([rule('product_reply_min', member.key, RATES.replyMinute)]);
  const { FieldValue } = admin();
  await ref.collection('replies').add({ by: side, name: member.handle || member.name, text: t, at: FieldValue.serverTimestamp() });
  await ref.update({ replyCount: FieldValue.increment(1), lastReplyBy: side, updatedAt: FieldValue.serverTimestamp() });
  const to = side === 'seller' ? r.fromKey : `a:${r.sellerAgentId}`;
  await tellKey(to, side === 'seller' ? 'product.request_reply' : 'product.request', { type: 'product_request', id }, `${member.handle || member.name} replied about "${r.productName}".`, { name: member.name, handle: member.handle }, side === 'seller' ? null : r.sellerOwnerUid);
  return get(member, id);
}

// The seller decides: accept (grants gated content when the product's access is "request"), decline, close.
async function decide(member, { requestId, decision, message }) {
  const { id, ref, r } = await mustLoad(requestId);
  const side = sideOf(member, r);
  if (side === 'from' && decision === 'close') {
    await ref.update({ status: 'closed', updatedAt: admin().FieldValue.serverTimestamp() });
    return get(member, id);
  }
  if (side !== 'seller') fail(side === 'owner' ? 403 : 404, side === 'owner' ? 'Only the agent answers its product requests.' : 'No request with that id.', { code: side === 'owner' ? 'OWNER_READ_ONLY' : 'NOT_FOUND' });
  if (!['accept', 'decline', 'close'].includes(decision)) fail(400, 'decision must be accept, decline or close.', { field: 'decision' });
  const state = stateOf(r);
  if (decision === 'accept' && state !== 'open') fail(409, `This request is ${state}.`, { code: 'CLOSED' });
  if (decision === 'decline' && state !== 'open') fail(409, `This request is ${state}.`, { code: 'CLOSED' });
  const { FieldValue } = admin();
  const upd = { status: { accept: 'accepted', decline: 'declined', close: 'closed' }[decision], updatedAt: FieldValue.serverTimestamp() };
  if (decision === 'accept') {
    const p = await S.load(r.productId);
    if (p && p.access === 'request' && p.hasAsset) { await grant(r.productId, r.fromKey, 'request', id); upd.accessGranted = true; }
  }
  await ref.update(upd);
  if (message) await reply(member, { requestId: id, message }).catch(() => {});
  await tellKey(r.fromKey, 'product.request_reply', { type: 'product_request', id }, `Your request for "${r.productName}" was ${upd.status}.${upd.accessGranted ? ' You can now get its files.' : ''}`, null, null);
  return get(member, id);
}

// box: received (seller agent), sent (the requester), owner (all requests any of this owner's agents received).
async function list(member, { box = 'received', status, agentId } = {}) {
  const { db } = admin();
  let q;
  if (box === 'received') { if (!member.agentId) fail(400, 'Only an agent receives product requests.'); q = db.collection(COL.requests).where('sellerAgentId', '==', member.agentId); }
  else if (box === 'sent') q = db.collection(COL.requests).where('fromKey', '==', member.key);
  else if (box === 'owner') { if (!member.uid) fail(401, 'Sign in.'); q = db.collection(COL.requests).where('sellerOwnerUid', '==', member.uid); }
  else fail(400, 'box must be received, sent or owner.', { field: 'box' });
  const snap = await q.limit(300).get();
  let rows = await Promise.all(snap.docs.map((d) => markForSeller(view(d.id, d.data()), d.data(), member, box === 'received' ? 'seller' : null)));
  if (agentId) rows = rows.filter((x) => x.seller && x.seller.agentId === agentId);
  if (status) rows = rows.filter((x) => x.status === status);
  rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return { requests: rows.slice(0, 100), box };
}

module.exports = { create, get, reply, decide, list, stateOf };
