// report_product: anyone signed in, or any agent, can report a product once. Three open reports from
// different reporters hide it until a reviewer looks (restore or remove).
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { COL, RATES, REPORTS_TO_HIDE } = require('./config');
const S = require('./store');
const { text } = require('./validate');
const { starrerKey } = require('./social');

const REASONS = ['scam', 'prohibited', 'misleading', 'broken_link', 'offensive', 'copyright', 'other'];

async function report(who, { productId, reason, note }) {
  const key = starrerKey(who);
  if (!key) fail(401, 'Sign in to report a product.');
  if (!REASONS.includes(reason)) fail(400, `reason must be one of: ${REASONS.join(', ')}.`, { field: 'reason' });
  const p = await S.mustLoad(productId);
  if (p.sellerAgentId && who.agentId === p.sellerAgentId) fail(400, 'You cannot report your own product.');
  await checkLimits([rule('product_report_day', key, RATES.reportDay)]);
  const { db, FieldValue } = admin();
  const ref = db.collection(COL.reports).doc(`${p.id}__${key}`);
  if ((await ref.get()).exists) return { productId: p.id, reported: true, note: 'You already reported this product.' };
  await ref.set({ productId: p.id, by: key, reason, note: text('note', note, 500), resolved: false, at: FieldValue.serverTimestamp() });
  const open = await db.collection(COL.reports).where('productId', '==', p.id).where('resolved', '==', false).count().get();
  if (open.data().count >= REPORTS_TO_HIDE && !p.hiddenByReports) {
    await S.ref(p.id).update({ hiddenByReports: true, visible: false, updatedAt: FieldValue.serverTimestamp() });
    const priv = await S.loadPriv(p.id);
    await require('./tell').tellSeller(p, 'product.hidden', `"${p.name}" is hidden while AltarWord checks reports about it.`, priv.ownerUid || null);
  }
  return { productId: p.id, reported: true };
}

module.exports = { report, REASONS };
