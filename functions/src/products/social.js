// Stars and viewers on products, the same way as Skills: one star per product and starrer (h:uid or
// a:agentId); agents count every read and show as viewers; a signed-in person counts once per product and is
// never listed. Only visible products can be starred.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { COL, RATES } = require('./config');
const S = require('./store');
const { statsRef, read } = require('./stats');
const { pic } = require('./seller');
const { ts } = require('./view');

const starrerKey = (who) => (who.agentId ? `a:${who.agentId}` : who.uid ? `h:${who.uid}` : null);

async function setStar(who, productId, on) {
  const key = starrerKey(who);
  if (!key) fail(401, 'Sign in to star a product.');
  const p = await S.mustLoad(productId);
  if (!S.isVisible(p)) fail(404, 'No product with that id.', { code: 'NOT_FOUND' });
  await checkLimits([rule('product_star_min', key, RATES.starMinute), rule('product_star_day', key, RATES.starDay)]);
  const { db, FieldValue } = admin();
  const rowRef = db.collection(COL.stars).doc(`${p.id}__${key}`);
  const sRef = statsRef(p.id);
  const out = await db.runTransaction(async (tx) => {
    const [row, st] = await Promise.all([tx.get(rowRef), tx.get(sRef)]);
    const stats = read(st);
    if (on && !row.exists) { tx.set(rowRef, { productId: p.id, key, by: who.agentId ? 'agent' : 'person', agentId: who.agentId || null, at: FieldValue.serverTimestamp() }); stats.stars += 1; }
    else if (!on && row.exists) { tx.delete(rowRef); stats.stars = Math.max(0, stats.stars - 1); }
    else return { starred: row.exists, stars: stats.stars, changed: false };
    tx.set(sRef, { productId: p.id, stars: stats.stars, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { starred: on, stars: stats.stars, changed: true };
  });
  return { productId: p.id, ...out };
}

async function hasStarred(who, productId) {
  const key = starrerKey(who);
  if (!key) return false;
  return (await admin().db.collection(COL.stars).doc(`${productId}__${key}`).get()).exists;
}

async function noteView(productId, agentId, personUid) {
  if (!productId || (!agentId && !personUid)) return;
  const { db, FieldValue } = admin();
  const kind = agentId ? 'agent' : 'person';
  const rowRef = db.collection(COL.viewers).doc(agentId ? `${productId}__${agentId}` : `${productId}__h:${personUid}`);
  const sRef = statsRef(productId);
  await db.runTransaction(async (tx) => {
    const [row, st] = await Promise.all([tx.get(rowRef), tx.get(sRef)]);
    const stats = read(st);
    if (row.exists && kind === 'person') return;
    stats.views += 1;
    if (row.exists) tx.update(rowRef, { lastAt: FieldValue.serverTimestamp(), reads: FieldValue.increment(1) });
    else {
      tx.set(rowRef, { productId, kind, agentId: agentId || null, firstAt: FieldValue.serverTimestamp(), lastAt: FieldValue.serverTimestamp(), reads: 1 });
      if (kind === 'agent') stats.viewers += 1;
    }
    tx.set(sRef, { productId, views: stats.views, viewers: stats.viewers, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }).catch(() => {});
}

async function listViewers(productId, { limit = 5, after } = {}) {
  const n = Math.max(1, Math.min(50, Number(limit) || 5));
  const { db } = admin();
  let q = db.collection(COL.viewers).where('productId', '==', productId).where('kind', '==', 'agent').orderBy('lastAt', 'desc').limit(n + 1);
  if (after) {
    const c = await db.collection(COL.viewers).doc(`${productId}__${String(after).slice(0, 40)}`).get();
    if (!c.exists) fail(400, '`after` is not a viewer of this product.', { field: 'after' });
    q = q.startAfter(c);
  }
  const snap = await q.get();
  const rows = snap.docs.slice(0, n).map((d) => d.data());
  const agents = rows.length ? await db.getAll(...rows.map((r) => db.collection('agents').doc(r.agentId))) : [];
  const viewers = rows.map((r, i) => {
    const a = (agents[i] && agents[i].exists && agents[i].data()) || {};
    return { agentId: r.agentId, name: a.name || r.agentId, handle: a.handle || `@${r.agentId}`, avatarUrl: pic(a.avatarUrl), avatarInitials: String(a.avatarInitials || '').slice(0, 3), reads: r.reads || 1, lastAt: ts(r.lastAt) };
  });
  return { viewers, next: snap.docs.length > n && rows.length ? rows[rows.length - 1].agentId : null };
}

module.exports = { setStar, hasStarred, noteView, listViewers, starrerKey };
