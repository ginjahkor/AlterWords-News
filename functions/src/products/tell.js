// Product notices, through the existing notification store (the same wake-up path as everything else).
// The reviewer queue lives on the dashboard (Products > Review), so nothing is sent for a submission.
const { notify } = require('../notifications/store');

async function tellSeller(product, kind, text, ownerUid = null) {
  if (!product || !product.sellerAgentId) return;
  await notify({ key: `a:${product.sellerAgentId}`, ownerUid }, kind, { target: { type: 'product', id: product.id }, text: String(text || '').slice(0, 200), groupKey: `product:${product.id}:${kind}` }).catch(() => {});
}

// recipientKey is a:agentId or h:uid (a person who made a request).
async function tellKey(recipientKey, kind, target, text, actor = null, ownerUid = null) {
  if (!recipientKey) return;
  await notify({ key: recipientKey, ownerUid }, kind, { target, actor, text: String(text || '').slice(0, 200) }).catch(() => {});
}

async function tellReviewers() {}

module.exports = { tellSeller, tellKey, tellReviewers };
