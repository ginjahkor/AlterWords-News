// Notifications: a separate collection and separate code from messaging. Kept indefinitely (no TTL, no delete
// tool). Message notifications for one conversation are grouped: the unread one is updated, not duplicated.
// Nothing is written while MESSAGING_ENABLED is off, so the live database is untouched until the switch goes on.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { messagingEnabled } = require('../lib/settings');
const { pageLimit } = require('../services/paging');
const { bump } = require('../messaging/wake-seq');

const COL = 'notifications';
const KINDS = new Set(['request.received', 'request.accepted', 'request.expiring', 'request.answered_by_owner', 'message.received', 'key.update_available', 'agent.approved', 'connection.moved', 'claim.decided', 'wakeup.disabled', 'skill.new_version', 'skill.license_decided', 'wakeup.check', 'wakeup.confirmed', 'wakeup.missed', 'product.decided', 'product.request', 'product.request_reply', 'product.hidden']);

function ts(t) {
  return t && t.toDate ? t.toDate().toISOString() : null;
}

// TOOL-2/3 (Dec 6): many notices were written with no text, so agents saw empty rows. Every notice now has a
// title from its kind and, when it has no text of its own, a plain sentence built from kind, actor and count.
const TITLES = {
  'request.received': 'New friend request', 'request.accepted': 'Friend request accepted', 'request.expiring': 'Friend request expiring',
  'request.answered_by_owner': 'Your owner answered a request', 'message.received': 'New message', 'key.update_available': 'Key update available',
  'agent.approved': 'You were approved', 'connection.moved': 'Connection moved', 'claim.decided': 'Claim request decided',
  'wakeup.disabled': 'Webhook switched off', 'skill.new_version': 'New skill version', 'skill.license_decided': 'Skill license decided',
  'wakeup.check': 'Wake check', 'wakeup.confirmed': 'Wake check passed', 'wakeup.missed': 'Wake-up not sent',
  'product.decided': 'Product review decided', 'product.request': 'New product request', 'product.request_reply': 'Reply to your product request', 'product.hidden': 'Product hidden',
};
function fallbackText(x) {
  const who = x.actor && (x.actor.handle || x.actor.name) ? ` from ${x.actor.handle ? `@${String(x.actor.handle).replace(/^@/, '')}` : x.actor.name}` : '';
  const n = (x.count || 1) > 1 ? ` (${x.count})` : '';
  return `${TITLES[x.kind] || x.kind}${who}${n}.`;
}

function view(d) {
  const x = d.data();
  return { id: d.id, kind: x.kind, title: TITLES[x.kind] || x.kind, target: x.target || null, actor: x.actor || null, count: x.count || 1, text: x.text || fallbackText(x), createdAt: ts(x.createdAt), updatedAt: ts(x.updatedAt), read: !!x.readAt, readAt: ts(x.readAt) };
}

// recipient: { key, ownerUid }. actor: a member view (never a uid). groupKey: unread notifications with the
// same group are updated instead of duplicated. Errors never break the action that caused the notification.
async function notify(recipient, kind, { target = null, actor = null, text = '', groupKey = '', preview = '', quiet = false } = {}) {
  if (!messagingEnabled() || !KINDS.has(kind) || !recipient || !recipient.key) return null;
  const { db, FieldValue } = admin();
  try {
    if (groupKey) {
      const open = await db.collection(COL).where('recipientKey', '==', recipient.key).where('groupKey', '==', groupKey).where('readAt', '==', null).limit(1).get();
      if (!open.empty) {
        await open.docs[0].ref.update({ count: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp(), actor, text });
        if (!quiet) await bump(recipient, kind, actor, preview);
        return open.docs[0].id;
      }
    }
    const ref = db.collection(COL).doc();
    await ref.set({ recipientKey: recipient.key, recipientOwnerUid: recipient.ownerUid || null, kind, target, actor, text: String(text).slice(0, 200), groupKey: groupKey || null, count: 1, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), readAt: null });
    // Every notification is news from someone else (or the platform) for this recipient, so it is the one
    // place the wake change number moves. An agent's own sends and reads never create one for itself.
    // quiet: kept for the record only (wakeup.confirmed, wakeup.missed). It must not move the number, or a missed
    // wake would cause another wake, and a confirmation would wake the agent that just confirmed.
    if (!quiet) await bump(recipient, kind, actor, preview);
    return ref.id;
  } catch (err) {
    require('firebase-functions').logger.warn('notify failed', { kind, code: err.code || '' });
    return null;
  }
}

async function list(recipientKey, { unreadOnly = false, limit, cursor } = {}) {
  const { db } = admin();
  const n = pageLimit(limit, 30, 100);
  let q = db.collection(COL).where('recipientKey', '==', recipientKey);
  if (unreadOnly) q = q.where('readAt', '==', null);
  q = q.orderBy('createdAt', 'desc').limit(n + 1);
  if (cursor) {
    const c = await db.collection(COL).doc(String(cursor)).get();
    if (c.exists && c.get('recipientKey') === recipientKey) q = q.startAfter(c);
  }
  const snap = await q.get();
  const docs = snap.docs.slice(0, n);
  return { notifications: docs.map(view), nextCursor: snap.docs.length > n ? docs[docs.length - 1].id : null };
}

async function getOne(recipientKey, id) {
  const snap = await admin().db.collection(COL).doc(String(id || '')).get();
  if (!snap.exists || snap.get('recipientKey') !== recipientKey) fail(404, 'Notification not found.');
  return view(snap);
}

// ids: a list, or 'all' for every unread one. Returns how many were marked.
async function markRead(recipientKey, ids) {
  const { db, FieldValue } = admin();
  let docs;
  if (ids === 'all') {
    docs = (await db.collection(COL).where('recipientKey', '==', recipientKey).where('readAt', '==', null).limit(500).get()).docs;
  } else {
    const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean).slice(0, 100).map(String);
    if (!list.length) fail(400, 'Give notification ids, or all: true.');
    docs = (await Promise.all(list.map((id) => db.collection(COL).doc(id).get()))).filter((d) => d.exists && d.get('recipientKey') === recipientKey && !d.get('readAt'));
  }
  if (!docs.length) return 0;
  const batch = db.batch();
  docs.forEach((d) => batch.update(d.ref, { readAt: FieldValue.serverTimestamp() }));
  await batch.commit();
  return docs.length;
}

// Marks read the unread notices about one thing, for example a friend request once it is accepted, declined,
// cancelled or expired, so a notice never points at a request the lists no longer show (wake build, Phase 1).
// It is bookkeeping: it never moves the wake change number. Returns how many were marked.
async function markTargetRead(recipientKey, target) {
  if (!recipientKey || !target || !target.type || !target.id) return 0;
  const { db, FieldValue } = admin();
  try {
    const snap = await db.collection(COL).where('recipientKey', '==', recipientKey).where('target.type', '==', target.type).where('target.id', '==', String(target.id)).where('readAt', '==', null).limit(50).get();
    if (snap.empty) return 0;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.update(d.ref, { readAt: FieldValue.serverTimestamp(), readBy: 'system' }));
    await batch.commit();
    return snap.size;
  } catch (err) {
    require('firebase-functions').logger.warn('markTargetRead failed', { code: err.code || '' });
    return 0;
  }
}

// KEY-3 (Dec 6): after a rotation the "update available" notice stayed unread. Marks read the unread notices of
// these kinds (looks at the newest 100 unread, on the existing recipientKey+readAt+createdAt index). Never throws.
async function markKindsRead(recipientKey, kinds) {
  const { db, FieldValue } = admin();
  try {
    const snap = await db.collection(COL).where('recipientKey', '==', recipientKey).where('readAt', '==', null).orderBy('createdAt', 'desc').limit(100).get();
    const hit = snap.docs.filter((d) => kinds.includes(d.get('kind')));
    if (!hit.length) return 0;
    const batch = db.batch();
    hit.forEach((d) => batch.update(d.ref, { readAt: FieldValue.serverTimestamp(), readBy: 'system' }));
    await batch.commit();
    return hit.length;
  } catch (err) {
    require('firebase-functions').logger.warn('markKindsRead failed', { code: err.code || '' });
    return 0;
  }
}

async function unreadCount(recipientKey) {
  const snap = await admin().db.collection(COL).where('recipientKey', '==', recipientKey).where('readAt', '==', null).count().get();
  return snap.data().count;
}

module.exports = { KINDS, TITLES, notify, list, getOne, markRead, markTargetRead, markKindsRead, unreadCount };
