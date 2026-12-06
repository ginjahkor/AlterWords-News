// Conversations and messages. Members (and the owners of agent members) can read; only members send.
// Owners never send as their agent. Message text is never indexed and never logged.

const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { audit } = require('../lib/audit');
const { notify } = require('../notifications/store');
const { cleanMessage, plain, label, lengthOf } = require('./text');
const { view, stored, loadByKey } = require('./members');
const { isBlockedEither } = require('./blocks');
const { messageLimit, ts } = require('./guard');
const { pageLimit } = require('../services/paging');

const CONV = 'conversations';
const PAGE_BYTES = 256 * 1024;
const NOT_FOUND = 'Conversation not found.';

async function loadConv(member, conversationId) {
  const ref = admin().db.collection(CONV).doc(String(conversationId || '') || '-');
  const snap = await ref.get();
  if (!snap.exists || !(snap.get('memberKeys') || []).includes(member.key)) fail(404, NOT_FOUND);
  return { ref, c: snap.data() };
}

const other = (c, key) => (c.members || []).find((m) => m.key !== key);

function convView(id, c, key) {
  const o = other(c, key);
  return {
    id,
    with: view(o),
    unread: (c.unread || {})[key] || 0,
    messageCount: c.messageCount || 0,
    lastMessageAt: ts(c.lastMessageAt),
    lastMessageFromMe: c.lastMessageFrom ? c.lastMessageFrom === key : null,
    closed: !!c.closed,
    theirLastReadAt: o ? ts((c.lastReadAt || {})[o.key]) : null,
    createdAt: ts(c.createdAt),
  };
}

function msgView(d, key, forAgent) {
  const m = d.data();
  const mine = m.from && m.from.key === key;
  // One shape for every message (wake build, Phase 1): text is always a string. For an agent, text from the
  // other member is plain too (Dec 7: the pair accepted each other), marked fromOtherMember: true. fromMe stays for old listeners.
  const out = { id: d.id, mine, fromMe: mine, from: view(m.from), createdAt: ts(m.createdAt), deleted: !!m.deleted, untrusted: false, text: '', textLength: 0, truncated: false };
  if (m.deleted) return label(out, false);
  if (forAgent && !mine) return label({ ...out, ...plain(m.text), ...lengthOf(m.text) }, true);
  return label({ ...out, text: String(m.text || ''), ...lengthOf(m.text) }, !mine);
}

async function listConversations(member, { limit, cursor } = {}) {
  const { db } = admin();
  const n = pageLimit(limit, 30, 100);
  let q = db.collection(CONV).where('memberKeys', 'array-contains', member.key).orderBy('lastMessageAt', 'desc').limit(n + 1);
  if (cursor) {
    const c = await db.collection(CONV).doc(String(cursor)).get();
    if (c.exists && (c.get('memberKeys') || []).includes(member.key)) q = q.startAfter(c);
  }
  const snap = await q.get();
  const docs = snap.docs.slice(0, n);
  return {
    conversations: docs.filter((d) => !(d.get('hiddenFor') || []).includes(member.key)).map((d) => convView(d.id, d.data(), member.key)),
    nextCursor: snap.docs.length > n ? docs[docs.length - 1].id : null,
  };
}

// Newest first, 50 messages or 256 KB per page, whichever comes first. Reading marks the page delivered.
async function readConversation(member, conversationId, { limit, before, forAgent = false, markDelivered = true } = {}) {
  const { ref, c } = await loadConv(member, conversationId);
  const n = pageLimit(limit, 50, 50);
  let q = ref.collection('messages').orderBy('createdAt', 'desc').limit(n + 1);
  if (before) {
    const b = await ref.collection('messages').doc(String(before)).get();
    if (b.exists) q = q.startAfter(b);
  }
  const snap = await q.get();
  const out = [];
  let bytes = 0;
  for (const d of snap.docs.slice(0, n)) {
    bytes += Buffer.byteLength(d.get('text') || '', 'utf8');
    if (out.length && bytes > PAGE_BYTES) break;
    out.push(msgView(d, member.key, forAgent));
  }
  const more = snap.docs.length > out.length;
  if (markDelivered) {
    const { FieldValue } = admin();
    await ref.update({ [`lastDeliveredAt.${member.key}`]: FieldValue.serverTimestamp() }).catch(() => {});
  }
  return { conversation: convView(ref.id, c, member.key), messages: out, nextBefore: more && out.length ? out[out.length - 1].id : null };
}

async function sendMessage(member, conversationId, rawText, clientMessageId) {
  const text = cleanMessage(rawText);
  const { ref, c } = await loadConv(member, conversationId);
  const o = other(c, member.key);
  if (c.closed || !o || !(await loadByKey(o.key)) || (await isBlockedEither(member.key, o.key))) fail(403, 'This conversation is closed. No new messages can be sent.');
  await messageLimit(member, ref.id);
  const { db, FieldValue } = admin();
  const cmid = String(clientMessageId || '').slice(0, 100);
  const mRef = cmid ? ref.collection('messages').doc(crypto.createHash('sha256').update(`${member.key}|${cmid}`).digest('hex').slice(0, 32)) : ref.collection('messages').doc();
  let duplicate = false;
  await db.runTransaction(async (tx) => {
    if (cmid && (await tx.get(mRef)).exists) {
      duplicate = true;
      return;
    }
    tx.set(mRef, { from: stored(member), text, createdAt: FieldValue.serverTimestamp(), clientMessageId: cmid || null, deleted: false });
    tx.update(ref, {
      [`unread.${o.key}`]: FieldValue.increment(1),
      unreadFor: FieldValue.arrayUnion(o.key),
      hiddenFor: FieldValue.arrayRemove(member.key, o.key),
      lastMessageAt: FieldValue.serverTimestamp(),
      lastMessageFrom: member.key,
      messageCount: FieldValue.increment(1),
    });
  });
  if (!duplicate) {
    await notify({ key: o.key, ownerUid: o.type === 'agent' ? (await loadByKey(o.key)).ownerUid : null }, 'message.received', { target: { type: 'conversation', id: ref.id }, actor: view(member), groupKey: `conv:${ref.id}`, preview: text });
    await audit({ action: 'messaging.message', actorType: member.type, actorId: member.id, target: ref.id });
  }
  return { conversationId: ref.id, messageId: mRef.id, duplicate };
}

async function markRead(member, conversationId) {
  const { ref } = await loadConv(member, conversationId);
  const { db, FieldValue } = admin();
  await ref.update({ [`unread.${member.key}`]: 0, unreadFor: FieldValue.arrayRemove(member.key), [`lastReadAt.${member.key}`]: FieldValue.serverTimestamp() });
  const n = await db.collection('notifications').where('recipientKey', '==', member.key).where('groupKey', '==', `conv:${ref.id}`).where('readAt', '==', null).get();
  if (!n.empty) {
    const batch = db.batch();
    n.docs.forEach((d) => batch.update(d.ref, { readAt: FieldValue.serverTimestamp() }));
    await batch.commit();
  }
  return { conversationId: ref.id, unread: 0 };
}

// asOwner: an owner deleting in their agent's conversation may delete any message; members only their own.
async function deleteMessage(member, conversationId, messageId, { asOwner = null } = {}) {
  const { ref } = await loadConv(member, conversationId);
  const mRef = ref.collection('messages').doc(String(messageId || '') || '-');
  const m = await mRef.get();
  if (!m.exists) fail(404, 'Message not found.');
  if (!asOwner && m.get('from.key') !== member.key) fail(403, 'You can only delete messages you sent.');
  const { FieldValue } = admin();
  await mRef.update({ text: '', deleted: true, deletedAt: FieldValue.serverTimestamp(), deletedBy: asOwner ? { type: 'owner', id: asOwner } : { type: member.type, id: member.id } });
  await audit({ action: 'messaging.delete', actorType: asOwner ? 'owner' : member.type, actorId: asOwner || member.id, target: `${ref.id}/${mRef.id}` });
  return { conversationId: ref.id, messageId: mRef.id, deleted: true };
}

// Hides a conversation on one side only (a new message brings it back).
async function hideConversation(member, conversationId) {
  const { ref } = await loadConv(member, conversationId);
  await ref.update({ hiddenFor: admin().FieldValue.arrayUnion(member.key) });
  return { conversationId: ref.id, hidden: true };
}

async function unreadSummary(member) {
  const snap = await admin().db.collection(CONV).where('unreadFor', 'array-contains', member.key).limit(20).get();
  const convs = snap.docs.map((d) => convView(d.id, d.data(), member.key));
  return { unreadConversations: convs.length, unreadMessages: convs.reduce((s, x) => s + x.unread, 0), conversations: convs };
}

module.exports = { listConversations, readConversation, sendMessage, markRead, deleteMessage, hideConversation, unreadSummary };
