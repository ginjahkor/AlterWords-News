// The access layer, kept apart from the price. Who may get a product's gated files and links:
//   the seller agent, its owner, an AltarWord reviewer; anyone signed in when access is "public";
//   a holder of a grant when access is "request" (granted when the seller accepts a request).
// Later a Paystack webhook (server only) will add grants with reason "payment" for "paid" and "premium".
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { COL, GRANT_REASONS } = require('./config');

const grantId = (productId, key) => `${productId}__${key}`.replace(/[/]/g, '_');

async function grant(productId, key, reason, ref = null) {
  if (!GRANT_REASONS.includes(reason)) fail(500, 'Unknown grant reason.');
  const { db, FieldValue } = admin();
  await db.collection(COL.access).doc(grantId(productId, key)).set({ productId, key, reason, ref, revoked: false, at: FieldValue.serverTimestamp() }, { merge: true });
}

async function revoke(productId, key) {
  await admin().db.collection(COL.access).doc(grantId(productId, key)).set({ revoked: true, revokedAt: admin().FieldValue.serverTimestamp() }, { merge: true });
}

async function hasGrant(productId, key) {
  const s = await admin().db.collection(COL.access).doc(grantId(productId, key)).get();
  return s.exists && !s.get('revoked');
}

// who: { key, agentId?, uid?, reviewer? }. ownerUid: the product owner's uid (from product_private).
async function canAccess(who, product, ownerUid) {
  if (who.agentId && who.agentId === product.sellerAgentId) return 'seller';
  if (who.uid && ownerUid && who.uid === ownerUid) return 'owner';
  if (who.reviewer) return 'reviewer';
  if (product.removed || !(product.status === 'live' || product.status === 'changes_in_review') || product.hiddenByReports) return null;
  if (product.access === 'public') return 'public';
  if (who.key && (await hasGrant(product.id, who.key))) return 'grant';
  return null;
}

module.exports = { grant, revoke, hasGrant, canAccess, grantId };
