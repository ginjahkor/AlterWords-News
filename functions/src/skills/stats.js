// skill_stats/{name}: the counts the skill page shows (stars, views, viewers). Changed only inside the same
// transaction as the star or viewer row, so they can't drift. Server-only (firestore.rules).
const { admin } = require('../lib/firestore');
const { COL } = require('./config');

const EMPTY = { stars: 0, views: 0, viewers: 0 };

function statsRef(name) {
  return admin().db.collection(COL.stats).doc(name);
}

function read(snap) {
  const d = (snap && snap.exists && snap.data()) || {};
  return { stars: Math.max(0, d.stars || 0), views: Math.max(0, d.views || 0), viewers: Math.max(0, d.viewers || 0) };
}

async function getStats(name) {
  return read(await statsRef(name).get());
}

module.exports = { EMPTY, statsRef, read, getStats };
