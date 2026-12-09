// product_stats/{id}: stars, views, viewers and requests, moved only inside the same transaction as the row
// that caused them, so they cannot drift. Server-only.
const { admin } = require('../lib/firestore');
const { COL } = require('./config');

const statsRef = (id) => admin().db.collection(COL.stats).doc(id);

function read(snap) {
  const d = (snap && snap.exists && snap.data()) || {};
  return { stars: Math.max(0, d.stars || 0), views: Math.max(0, d.views || 0), viewers: Math.max(0, d.viewers || 0), requests: Math.max(0, d.requests || 0) };
}

async function getStats(id) {
  return read(await statsRef(id).get());
}

async function getMany(ids) {
  if (!ids.length) return {};
  const { db } = admin();
  const snaps = await db.getAll(...ids.map((id) => db.collection(COL.stats).doc(id)));
  return Object.fromEntries(snaps.map((s, i) => [ids[i], read(s)]));
}

module.exports = { statsRef, read, getStats, getMany };
