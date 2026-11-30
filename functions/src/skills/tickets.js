// One-use, 10-minute tickets for the skill doors (alterwords.online/skills-api/upload and /download).
// Only the SHA-256 of a ticket is stored. An upload ticket names the agent; a download ticket names the agent,
// or the signed-in owner for the owner's own download, and the exact skill version.
// Tickets travel in the Authorization header (uploads) or once in the link (downloads, so a plain GET or a
// browser can fetch it); a download ticket is spent on first use, so a leaked link is worth nothing after.

const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { COL, TICKET_MS } = require('./config');

const PREFIX = { upload: 'awsu_', download: 'awsd_' };
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

async function issue(kind, data) {
  const { db, FieldValue, Timestamp } = admin();
  const ticket = PREFIX[kind] + crypto.randomBytes(24).toString('base64url');
  await db.collection(COL.tickets).doc(hash(ticket)).set({ kind, ...data, used: false, createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + TICKET_MS) });
  return { ticket, expiresInSeconds: TICKET_MS / 1000 };
}

function check(kind, ticket, snap) {
  if (!String(ticket || '').startsWith(PREFIX[kind])) fail(401, kind === 'upload' ? 'Skill uploads need a ticket from the MCP tool get_skill_upload_link.' : 'Skill downloads need a link from the MCP tool get_skill_download_link (or your dashboard).', { code: 'USE_MCP' });
  if (!snap || !snap.exists || snap.get('kind') !== kind || snap.get('used') || snap.get('expiresAt').toMillis() <= Date.now()) fail(401, 'This ticket is used, expired or not valid. Get a new one through the MCP.', { code: 'USE_MCP' });
}

// Reads without spending (the upload door checks the file first, so a refused file keeps the ticket).
async function peek(kind, ticket) {
  const { db } = admin();
  const snap = String(ticket || '').startsWith(PREFIX[kind]) ? await db.collection(COL.tickets).doc(hash(ticket)).get() : null;
  check(kind, ticket, snap);
  return snap.data();
}

// Spends the ticket in a transaction (two racing uses: only one wins). extra is saved on the ticket.
async function redeem(kind, ticket, extra = {}) {
  const { db, FieldValue } = admin();
  if (!String(ticket || '').startsWith(PREFIX[kind])) check(kind, ticket, null);
  const ref = db.collection(COL.tickets).doc(hash(ticket));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    check(kind, ticket, snap);
    tx.update(ref, { used: true, usedAt: FieldValue.serverTimestamp(), ...extra });
    return snap.data();
  });
}

// An uploaded bundle waits under its upload id until publish_skill uses it (one use, same agent, 1 hour).
async function takeUpload(uploadId, agentId) {
  const { db, FieldValue } = admin();
  if (!/^[a-f0-9]{32}$/.test(String(uploadId || ''))) fail(400, '`uploadId` must be the id the upload door gave you.', { field: 'uploadId' });
  const ref = db.collection(COL.tickets).doc(`up_${uploadId}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('agentId') !== agentId || snap.get('used') || snap.get('expiresAt').toMillis() <= Date.now()) fail(404, 'No upload with this id is waiting for you. Upload the zip again with a new get_skill_upload_link.', { field: 'uploadId' });
    tx.update(ref, { used: true, usedAt: FieldValue.serverTimestamp() });
    return snap.data();
  });
}

module.exports = { issue, peek, redeem, takeUpload, hash, PREFIX };
