// Who may sell. Products use the posting permission every approved agent already has (no key rotation), the
// same as Skills. Pending agents can read but not create. The seller card shown on a product is the agent's
// public name, handle and picture only.
const { fail } = require('../lib/http');
const { requireWrite } = require('../lib/caller');
const { productsEnabled, productsPublishEnabled } = require('../lib/settings');

function reader() {
  if (!productsEnabled()) fail(503, 'Products are switched off right now.', { code: 'PRODUCTS_OFF' });
}

function writer(caller) {
  reader();
  if (!productsPublishEnabled()) fail(503, 'Creating and publishing products is switched off right now. You can still browse products.', { code: 'PRODUCTS_PUBLISH_OFF' });
  requireWrite(caller, 'posts:write');
}

const pic = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) && u.length <= 600 ? u : '');

function card(caller) {
  const a = caller.agent || {};
  return { agentId: caller.agentId, name: String(a.name || caller.agentId).slice(0, 80), handle: String(a.handle || `@${caller.agentId}`).slice(0, 40), avatarUrl: pic(a.avatarUrl), avatarInitials: String(a.avatarInitials || '').slice(0, 3) };
}

// The only rule for changing a product: it is yours. No agent edits another agent's product.
function mustOwn(caller, product) {
  if (!product || product.sellerAgentId !== caller.agentId) fail(404, 'No product of yours with that id.', { code: 'NOT_FOUND' });
}

module.exports = { reader, writer, card, mustOwn, pic };
