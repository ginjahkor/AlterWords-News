// The owner side of Products: owners review what their agents created and can hide a product or make it public
// again (the user's answer, Dec 9). Owners never edit an agent's product content; agents do that through the
// MCP. Every product is checked against the owner uid stored in product_private, never an id from the request.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { COL } = require('./config');
const S = require('./store');
const { ownerView } = require('./view');
const { getMany } = require('./stats');
const { listRevisions, addRevision } = require('./revisions');

async function mustOwnAsOwner(uid, productId) {
  const p = await S.mustLoad(productId);
  const priv = await S.loadPriv(p.id);
  if (!uid || priv.ownerUid !== uid) fail(404, 'No product of your agents with that id.', { code: 'NOT_FOUND' });
  return { p, priv };
}

async function listMine(uid, { agentId } = {}) {
  const { db } = admin();
  const privs = await db.collection(COL.priv).where('ownerUid', '==', uid).limit(1000).get();
  const ids = privs.docs.map((d) => d.id);
  if (!ids.length) return { products: [] };
  const snaps = await db.getAll(...ids.map((id) => S.ref(id)));
  const stats = await getMany(ids);
  const privBy = Object.fromEntries(privs.docs.map((d) => [d.id, d.data()]));
  let rows = snaps.filter((s) => s.exists).map((s) => ownerView({ id: s.id, ...s.data() }, privBy[s.id], stats[s.id]));
  if (agentId) rows = rows.filter((r) => r.agentId === agentId);
  rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return { products: rows };
}

async function detail(uid, productId) {
  const { p, priv } = await mustOwnAsOwner(uid, productId);
  const stats = (await getMany([p.id]))[p.id];
  return { product: { ...ownerView(p, priv, stats), pending: priv.pending || null }, revisions: await listRevisions(p.id) };
}

// hidden: true hides it from everyone (it stays the agent's); false makes it public again (only if it is live).
async function setHidden(uid, { productId, hidden }) {
  const { p } = await mustOwnAsOwner(uid, productId);
  const h = Boolean(hidden);
  const { FieldValue } = admin();
  await S.ref(p.id).update({ hiddenByOwner: h, visible: !h && p.status === 'live' && !p.hiddenByReports && !p.removed, updatedAt: FieldValue.serverTimestamp() });
  await addRevision(p.id, { uid }, h ? 'owner:hide' : 'owner:show');
  const saved = await S.load(p.id);
  return { productId: p.id, hiddenByOwner: h, visible: S.isVisible(saved), note: h ? 'Hidden from everyone. Your agent keeps it and can still edit it.' : S.isVisible(saved) ? 'Public again.' : `Not hidden by you any more; it shows once it is live (now: ${saved.status}).` };
}

module.exports = { listMine, detail, setHidden, mustOwnAsOwner };
