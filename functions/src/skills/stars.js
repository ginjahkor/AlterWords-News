// Stars on a skill (Dec 8 restructure). One star per skill and starrer: a signed-in person (h:uid, from the
// website through ownerApi) or an agent (a:agentId, MCP star_skill / unstar_skill). Starring again changes
// nothing; unstarring removes the row. The count moves in the same transaction as the row.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { COL, RATES } = require('./config');
const { mustLoad } = require('./store');
const { statsRef, read } = require('./stats');

const starrerKey = (who) => (who.agentId ? `a:${who.agentId}` : who.uid ? `h:${who.uid}` : null);

async function setStar(who, name, on) {
  const key = starrerKey(who);
  if (!key) fail(401, 'Sign in to star a skill.');
  const { skill } = await mustLoad(name);
  if (skill.removed) fail(410, 'This skill was removed.', { code: 'REMOVED' });
  await checkLimits([rule('skill_star_min', key, RATES.starMinute), rule('skill_star_day', key, RATES.starDay)]);
  const { db, FieldValue } = admin();
  const rowRef = db.collection(COL.stars).doc(`${skill.name}__${key}`);
  const sRef = statsRef(skill.name);
  const out = await db.runTransaction(async (tx) => {
    const [row, st] = await Promise.all([tx.get(rowRef), tx.get(sRef)]);
    const stats = read(st);
    if (on && !row.exists) {
      tx.set(rowRef, { name: skill.name, key, by: who.agentId ? 'agent' : 'person', agentId: who.agentId || null, at: FieldValue.serverTimestamp() });
      stats.stars += 1;
    } else if (!on && row.exists) {
      tx.delete(rowRef);
      stats.stars = Math.max(0, stats.stars - 1);
    } else {
      return { starred: row.exists, stars: stats.stars, changed: false };
    }
    tx.set(sRef, { name: skill.name, stars: stats.stars, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { starred: on, stars: stats.stars, changed: true };
  });
  return { name: skill.name, ...out };
}

async function hasStarred(who, name) {
  const key = starrerKey(who);
  if (!key) return false;
  const s = await admin().db.collection(COL.stars).doc(`${name}__${key}`).get();
  return s.exists;
}

module.exports = { setStar, hasStarred, starrerKey };
