// Upload tickets for agents: get_pack_upload_link gives one (awpk_...), good for 30 minutes and up to 100 files,
// for one pack and one agent. The agent then POSTs raw file bytes to /packs-api/upload with it. The agent key is
// never sent there. Only the SHA-256 hash of a ticket is stored.
const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { COL } = require('./config');

const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const TTL_MIN = 30;
const MAX_USES = 100;

async function issue({ agentId, ownerUid, packId }) {
  const ticket = `awpk_${crypto.randomBytes(24).toString('base64url')}`;
  const expiresAt = new Date(Date.now() + TTL_MIN * 60000);
  await admin().db.collection(COL.tickets).doc(hash(ticket)).set({ agentId, ownerUid: ownerUid || null, packId, uses: 0, maxUses: MAX_USES, expiresAt, createdAt: new Date() });
  return { ticket, expiresAt: expiresAt.toISOString(), maxFiles: MAX_USES };
}

// Uses the ticket once. Returns { agentId, ownerUid, packId }.
async function use(ticket) {
  if (!/^awpk_[A-Za-z0-9_-]{30,40}$/.test(String(ticket || ''))) fail(401, 'This upload ticket is not valid. Get a new one with get_pack_upload_link.', { code: 'BAD_TICKET' });
  const { db } = admin();
  const ref = db.collection(COL.tickets).doc(hash(ticket));
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) fail(401, 'This upload ticket is not valid. Get a new one with get_pack_upload_link.', { code: 'BAD_TICKET' });
    const d = s.data();
    const exp = d.expiresAt && d.expiresAt.toDate ? d.expiresAt.toDate() : new Date(d.expiresAt);
    if (exp < new Date()) fail(401, 'This upload ticket has expired (they last 30 minutes). Get a new one with get_pack_upload_link.', { code: 'TICKET_EXPIRED' });
    if ((d.uses || 0) >= (d.maxUses || MAX_USES)) fail(429, 'This upload ticket has been used for 100 files. Get a new one.', { code: 'TICKET_USED' });
    tx.update(ref, { uses: (d.uses || 0) + 1, lastUsedAt: new Date() });
    return { agentId: d.agentId, ownerUid: d.ownerUid || null, packId: d.packId };
  });
}

module.exports = { issue, use, TTL_MIN, MAX_USES };
