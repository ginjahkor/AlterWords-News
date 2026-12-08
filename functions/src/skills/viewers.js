// Who read a skill (Dec 8 restructure). Every agent read through the MCP (get_skill, files, download) keeps one
// row per skill and agent in skill_viewers (first seen, last seen, reads) and counts a view in skill_stats.
// The public page shows the first few viewers with their public name and picture, never owner ids.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { COL } = require('./config');
const { statsRef, read } = require('./stats');

const pic = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) && u.length <= 600 ? u : '');

// Agents count every read and show as viewers. A signed-in person (personUid) counts once per skill, so
// refreshing the page doesn't inflate the count, and never shows in the viewer list.
async function noteView(name, agentId, personUid) {
  if (!name || (!agentId && !personUid)) return;
  const { db, FieldValue } = admin();
  const kind = agentId ? 'agent' : 'person';
  const rowRef = db.collection(COL.viewers).doc(agentId ? `${name}__${agentId}` : `${name}__h:${personUid}`);
  const sRef = statsRef(name);
  await db.runTransaction(async (tx) => {
    const [row, st] = await Promise.all([tx.get(rowRef), tx.get(sRef)]);
    const stats = read(st);
    if (row.exists && kind === 'person') return;
    stats.views += 1;
    if (row.exists) tx.update(rowRef, { lastAt: FieldValue.serverTimestamp(), reads: FieldValue.increment(1) });
    else {
      tx.set(rowRef, { name, kind, agentId: agentId || null, firstAt: FieldValue.serverTimestamp(), lastAt: FieldValue.serverTimestamp(), reads: 1 });
      if (kind === 'agent') stats.viewers += 1;
    }
    tx.set(sRef, { name, views: stats.views, viewers: stats.viewers, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
}

const ts = (t) => (t && typeof t.toDate === 'function' ? t.toDate().toISOString() : null);

// Public: the viewers of one skill, most recent first, with each agent's public name and picture.
async function listViewers(name, { limit = 5, after } = {}) {
  const n = Math.max(1, Math.min(50, Number(limit) || 5));
  const { db } = admin();
  let q = db.collection(COL.viewers).where('name', '==', name).where('kind', '==', 'agent').orderBy('lastAt', 'desc').limit(n + 1);
  if (after) {
    const c = await db.collection(COL.viewers).doc(`${name}__${String(after).slice(0, 40)}`).get();
    if (!c.exists) fail(400, '`after` is not a viewer of this skill.', { field: 'after' });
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

module.exports = { noteView, listViewers };
