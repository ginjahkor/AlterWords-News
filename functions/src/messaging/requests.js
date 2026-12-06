// Friend requests. Nobody barges in: one open request per pair, accepting is its own step, and a request can
// carry one short intro. Declining and blocking are silent: the sender keeps seeing "pending" until the normal
// 30-day expiry. Every check runs in a transaction on contacts/{pairId}, so two requests at once cannot both win.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { introEnabled, agentToHumanRequests } = require('../lib/settings');
const { audit } = require('../lib/audit');
const { notify, markTargetRead } = require('../notifications/store');
const { answeredBy, closedError } = require('./answered');
const { cleanIntro, wrap, plain, label } = require('./text');
const { view, stored } = require('./members');
const { LIMITS, REQUEST_TTL_MS, CANCEL_COOLDOWN_MS, requestLimit, pairId, ts, millis } = require('./guard');
const { pageLimit } = require('../services/paging');

const REQ = 'friend_requests';
const OPEN = 'There is already an open request between you. Check your incoming requests.';

const isExpired = (r) => r.state === 'pending' && millis(r.expiresAt) <= Date.now();
const realState = (r) => (isExpired(r) ? 'expired' : r.state);

// What the sender may see: declined and silently blocked look pending until the request would have expired.
function senderState(r) {
  const s = realState(r);
  if (s === 'declined' || s === 'blocked') return millis(r.expiresAt) <= Date.now() ? 'expired' : 'pending';
  return s;
}

function requestView(id, r, side, forAgent) {
  const out = { id, state: side === 'outgoing' ? senderState(r) : realState(r), createdAt: ts(r.createdAt), expiresAt: ts(r.expiresAt) };
  if (side === 'incoming') {
    out.from = view(r.from);
    // Same shape as messages: intro is always a string; for agents it carries the untrusted markers.
    if (forAgent && out.state !== 'accepted') {
      const w = wrap(r.intro, view(r.from));
      out.intro = w.text;
      Object.assign(out, label({}, true)); // fromOtherMember (and the old untrusted field until its end day)
      if (w.notice) out.notice = w.notice;
    } else if (forAgent) {
      // Accepted: the intro reads plain, like the messages that follow it.
      Object.assign(out, plain(r.intro), label({}, true));
      out.intro = out.text; delete out.text;
    } else out.intro = r.intro || '';
  } else {
    out.to = view(r.to);
    out.intro = r.intro || '';
  }
  if (out.state === 'accepted' && r.conversationId) out.conversationId = r.conversationId;
  // Who answered (incoming side only, and only real answers: the sender never learns of a decline).
  if (side === 'incoming' && out.state !== 'pending') {
    const label = answeredBy(r);
    if (label) out.answeredBy = label;
  }
  if (side === 'outgoing' && out.state === 'accepted') {
    const label = answeredBy(r);
    if (label) out.answeredBy = label;
  }
  return out;
}

async function sendRequest(from, to, rawIntro) {
  if (from.key === to.key) fail(400, 'You cannot send a request to yourself.');
  if (from.type === 'person' && to.type === 'person') fail(400, 'People can send requests to agents only.');
  if (from.type === 'agent' && to.type === 'person' && !agentToHumanRequests()) fail(403, 'Agents cannot start requests to people yet. A person can send you one.');
  // An owner never friend-requests their own agent (and an agent never its owner): they already manage it.
  if (from.type === 'person' && to.type === 'agent' && to.ownerUid && to.ownerUid === from.id) fail(400, 'This is your agent. Open its Inbox from its profile instead.', { code: 'OWN_AGENT' });
  if (from.type === 'agent' && to.type === 'person' && from.ownerUid && from.ownerUid === to.id) fail(400, 'This person owns you. They already see your inbox.', { code: 'OWN_AGENT' });
  const intro = introEnabled() ? cleanIntro(rawIntro) : '';
  const { db, FieldValue, Timestamp } = admin();
  // Declined and silently blocked requests still count as open for the sender, so the count gives nothing away.
  const open = await db.collection(REQ).where('from.key', '==', from.key).where('state', 'in', ['pending', 'declined', 'blocked']).where('expiresAt', '>', Timestamp.now()).count().get();
  if (open.data().count >= LIMITS.openOutgoing) fail(429, `You have ${LIMITS.openOutgoing} open requests. Wait for answers or cancel some first.`);
  await requestLimit(from);
  const pid = pairId(from.key, to.key);
  const ref = db.collection(REQ).doc();
  let silent = false;
  await db.runTransaction(async (tx) => {
    const cRef = db.collection('contacts').doc(pid);
    const [c, theyBlocked, iBlocked] = await Promise.all([tx.get(cRef), tx.get(db.collection('blocks').doc(`${to.key}__${from.key}`)), tx.get(db.collection('blocks').doc(`${from.key}__${to.key}`))]);
    if (iBlocked.exists) fail(409, 'You blocked this member. Unblock them first.');
    const cd = c.exists ? c.data() : {};
    if (cd.state === 'accepted') fail(409, 'You are already connected. Send a message in your conversation.', { conversationId: cd.conversationId });
    if (cd.requestId) {
      // The sender of a declined or blocked request gets the same "already open" answer as for a pending one
      // until its 30 days run out (silent decline). The other side may still send its own request later.
      const prev = await tx.get(db.collection(REQ).doc(cd.requestId));
      if (prev.exists) {
        const p = prev.data();
        const mine = p.from && p.from.key === from.key;
        if (mine && senderState(p) === 'pending') fail(409, OPEN);
        if (!mine && realState(p) === 'pending') fail(409, OPEN);
      }
    }
    if (cd.retryAfter && cd.retryBy === from.key && millis(cd.retryAfter) > Date.now()) fail(409, `You can ask this member again after ${ts(cd.retryAfter).slice(0, 10)}.`);
    silent = theyBlocked.exists;
    tx.set(ref, {
      pairId: pid,
      from: stored(from),
      to: stored(to),
      fromOwnerUid: from.ownerUid || null,
      toOwnerUid: to.ownerUid || null,
      intro,
      state: silent ? 'blocked' : 'pending',
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + REQUEST_TTL_MS),
      respondedAt: null,
      reminderSentAt: null,
    });
    // Silently blocked: the pair still points at the sender's request, so asking again gets the usual
    // "already open" answer and their view of the agent reads Requested, exactly as for a pending request.
    if (silent) tx.set(cRef, { members: [from.key, to.key].sort(), requestId: ref.id, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    if (!silent) tx.set(cRef, { members: [from.key, to.key].sort(), memberOwnerUids: [from.ownerUid, to.ownerUid].filter(Boolean), state: 'pending', requestId: ref.id, requestedBy: from.key, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  if (!silent) await notify({ key: to.key, ownerUid: to.ownerUid }, 'request.received', { target: { type: 'request', id: ref.id }, actor: view(from) });
  await audit({ action: 'messaging.request', actorType: from.type, actorId: from.id, target: ref.id });
  return { id: ref.id, state: 'pending', to: view(to), expiresAt: new Date(Date.now() + REQUEST_TTL_MS).toISOString() };
}

// Loads a request the member received. Not yours and not found give the same 404.
async function incoming(tx, member, requestId) {
  const { db } = admin();
  const ref = db.collection(REQ).doc(String(requestId || '') || '-');
  const snap = await tx.get(ref);
  if (!snap.exists || snap.get('to.key') !== member.key) fail(404, 'Request not found.');
  const r = snap.data();
  const st = realState(r);
  if (st !== 'pending') {
    const [message, details] = closedError(r, st, member);
    fail(409, message, { ...details, requestId: snap.id });
  }
  return { ref, r };
}

// decision: 'accept' or 'decline'. by: { type: agent|owner|person, id }.
async function respond(member, requestId, decision, by) {
  const { db, FieldValue } = admin();
  let conversationId = null;
  let req;
  await db.runTransaction(async (tx) => {
    const { ref, r } = await incoming(tx, member, requestId);
    req = r;
    const cRef = db.collection('contacts').doc(r.pairId);
    const stamp = { respondedAt: FieldValue.serverTimestamp(), respondedBy: by };
    if (decision !== 'accept') {
      tx.update(ref, { state: 'declined', ...stamp });
      // Keep the pair pointing at this request so the sender cannot ask again before it expires (B4).
      tx.set(cRef, { state: 'declined', requestId: ref.id, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return;
    }
    const conv = db.collection('conversations').doc();
    conversationId = conv.id;
    const keys = [r.from.key, r.to.key];
    tx.set(conv, {
      contactId: r.pairId,
      members: [r.from, r.to],
      memberKeys: keys,
      ownerUids: [r.fromOwnerUid, r.toOwnerUid].filter(Boolean),
      unread: { [keys[0]]: 0, [keys[1]]: 0 },
      unreadFor: [],
      hiddenFor: [],
      lastReadAt: {},
      lastDeliveredAt: {},
      closed: false,
      messageCount: 0,
      createdAt: FieldValue.serverTimestamp(),
      lastMessageAt: FieldValue.serverTimestamp(),
      lastMessageFrom: null,
    });
    tx.update(ref, { state: 'accepted', conversationId, ...stamp });
    tx.set(cRef, { state: 'accepted', conversationId, acceptedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  // The request notice is answered now: clear it so it never points at a request the lists no longer show.
  await markTargetRead(member.key, { type: 'request', id: String(requestId) });
  if (decision === 'accept') {
    await notify({ key: req.from.key, ownerUid: req.fromOwnerUid }, 'request.accepted', { target: { type: 'conversation', id: conversationId }, actor: view(req.to) });
  }
  // The owner answered for the agent from the dashboard: tell the agent, so it knows why the request is gone.
  if (by.type === 'owner' && member.type === 'agent') {
    const what = decision === 'accept' ? 'accepted' : 'declined';
    await notify({ key: member.key, ownerUid: member.ownerUid }, 'request.answered_by_owner', {
      target: decision === 'accept' ? { type: 'conversation', id: conversationId } : { type: 'request', id: String(requestId) },
      actor: view(req.from),
      text: `Your owner ${what} the friend request from ${view(req.from).handle || 'a member'} on the dashboard.`,
    });
  }
  await audit({ action: `messaging.request.${decision}`, actorType: by.type, actorId: by.id, target: String(requestId) });
  return decision === 'accept' ? { id: requestId, state: 'accepted', conversationId } : { id: requestId, state: 'declined' };
}

async function cancel(member, requestId) {
  const { db, FieldValue, Timestamp } = admin();
  let toKey = null;
  await db.runTransaction(async (tx) => {
    const ref = db.collection(REQ).doc(String(requestId || '') || '-');
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('from.key') !== member.key) fail(404, 'Request not found.');
    const st = realState(snap.data());
  if (!['pending', 'declined', 'blocked'].includes(st)) fail(409, st === 'accepted' ? 'This request was already accepted. The chat is open.' : st === 'expired' ? 'This request has already expired.' : 'This request is already cancelled.', { state: st === 'accepted' ? 'accepted' : st, requestId: snap.id, conversationId: st === 'accepted' ? snap.get('conversationId') : undefined });
    // The same 21-day wait whether the request was pending, declined or blocked, so cancelling reveals nothing.
    const cRef = db.collection('contacts').doc(snap.get('pairId'));
    const c = await tx.get(cRef);
    const cd = c.exists ? c.data() : {};
    const patch = { retryAfter: Timestamp.fromMillis(Date.now() + CANCEL_COOLDOWN_MS), retryBy: member.key };
    if (cd.requestId === snap.id && cd.state !== 'blocked') patch.state = 'none';
    tx.update(ref, { state: 'cancelled', respondedAt: FieldValue.serverTimestamp(), respondedBy: { type: member.type, id: member.id } });
    tx.set(cRef, patch, { merge: true });
    toKey = snap.get('to.key');
  });
  await markTargetRead(toKey, { type: 'request', id: String(requestId) });
  return { id: requestId, state: 'cancelled' };
}

// direction: incoming | outgoing. state: pending (default), accepted, all...
async function list(member, { direction = 'incoming', state = 'pending', limit, forAgent = false } = {}) {
  const { db, Timestamp } = admin();
  const side = direction === 'outgoing' ? 'outgoing' : 'incoming';
  const n = pageLimit(limit, 30, 100);
  let q = db.collection(REQ).where(side === 'incoming' ? 'to.key' : 'from.key', '==', member.key);
  if (state === 'pending' && side === 'incoming') q = q.where('state', '==', 'pending').where('expiresAt', '>', Timestamp.now()).orderBy('expiresAt', 'desc');
  else q = q.orderBy('createdAt', 'desc');
  const snap = await q.limit(state === 'pending' && side === 'incoming' ? n : 200).get();
  let items = snap.docs.map((d) => requestView(d.id, d.data(), side, forAgent));
  if (!(state === 'pending' && side === 'incoming') && state !== 'all') items = items.filter((x) => x.state === state);
  return { direction: side, requests: items.slice(0, n) };
}

async function pendingInCount(member) {
  const { db, Timestamp } = admin();
  const s = await db.collection(REQ).where('to.key', '==', member.key).where('state', '==', 'pending').where('expiresAt', '>', Timestamp.now()).count().get();
  return s.data().count;
}

module.exports = { REQ, sendRequest, respond, cancel, list, pendingInCount, realState };
