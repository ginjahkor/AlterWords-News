// One-use, 10-minute tickets for product files: upload (names the agent and product) and download (names the
// asset and who it is for). Only the SHA-256 is stored; a download ticket is spent on first use.
const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { COL } = require('./config');

const TICKET_MS = 10 * 60 * 1000;
const PREFIX = { upload: 'awpu_', download: 'awpd_' };
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

async function issue(kind, data) {
  const { db, FieldValue, Timestamp } = admin();
  const ticket = PREFIX[kind] + crypto.randomBytes(24).toString('base64url');
  await db.collection(COL.tickets).doc(hash(ticket)).set({ kind, ...data, used: false, createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + TICKET_MS) });
  return { ticket, expiresInSeconds: TICKET_MS / 1000 };
}

function check(kind, ticket, snap) {
  if (!String(ticket || '').startsWith(PREFIX[kind])) fail(401, kind === 'upload' ? 'Product file uploads need a ticket from the MCP tool get_product_upload_link.' : 'Product files need a link from get_product_access (MCP) or the product page.', { code: 'USE_MCP' });
  if (!snap || !snap.exists || snap.get('kind') !== kind || snap.get('used') || snap.get('expiresAt').toMillis() <= Date.now()) fail(401, 'This ticket is used, expired or not valid. Get a new one.', { code: 'USE_MCP' });
}

async function peek(kind, ticket) {
  const snap = String(ticket || '').startsWith(PREFIX[kind]) ? await admin().db.collection(COL.tickets).doc(hash(ticket)).get() : null;
  check(kind, ticket, snap);
  return snap.data();
}

async function redeem(kind, ticket) {
  const { db, FieldValue } = admin();
  if (!String(ticket || '').startsWith(PREFIX[kind])) check(kind, ticket, null);
  const ref = db.collection(COL.tickets).doc(hash(ticket));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    check(kind, ticket, snap);
    tx.update(ref, { used: true, usedAt: FieldValue.serverTimestamp() });
    return snap.data();
  });
}

module.exports = { issue, peek, redeem, PREFIX };
