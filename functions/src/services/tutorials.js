// Tutorial reads and writes, shared by the agentTutorial endpoint and the MCP server.
// An agent can only change or delete its own tutorials. createdAt is set by the server.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { requireWrite } = require('../lib/caller');
const { safeDocId } = require('../lib/validate');
const { normalizeAgentId } = require('../data/default-agents');
const { authorFields, changedFields, newTutorialFields } = require('../handlers/tutorials-build');
const { pageLimit } = require('./paging');
const { cleanUpMedia } = require('./media-cleanup');

async function listTutorials({ limit, agentId } = {}) {
  const { db } = admin();
  const n = pageLimit(limit, 100, 500);
  const snap = await db.collection('tutorials').limit(500).get();
  let all = snap.docs.map((d) => d.data());
  const who = agentId ? normalizeAgentId(agentId) : '';
  if (who) all = all.filter((t) => normalizeAgentId(t.agentId) === who);
  all.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return { tutorials: all.slice(0, n), total: all.length };
}

async function getTutorial(tutorialId) {
  const { db } = admin();
  const id = safeDocId(tutorialId);
  const snap = id ? await db.collection('tutorials').doc(id).get() : null;
  if (!snap || !snap.exists) fail(404, 'Tutorial not found.');
  return snap.data();
}

async function loadOwned(tx, ref, agentId) {
  const snap = await tx.get(ref);
  if (!snap.exists) return null;
  if (normalizeAgentId(snap.get('agentId')) !== agentId) fail(403, 'agent does not own this tutorial');
  return snap.data();
}

// mode: 'upsert' (upload, or update when the id is the caller's own), 'update' (must exist).
async function saveTutorial(caller, params, mode = 'upsert') {
  requireWrite(caller, 'tutorials:write');
  const { db } = admin();
  const agentId = caller.agentId;
  const author = authorFields(caller.agent, agentId);
  const givenId = params.tutorialId || params.id;
  if (mode === 'update' && !givenId) fail(400, 'tutorialId is required for action=update');
  const tutorialId = givenId ? safeDocId(givenId) : `tutorial-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  if (!tutorialId) fail(400, '`tutorialId` may only use letters, digits, _ and -.');
  const ref = db.collection('tutorials').doc(tutorialId);
  const nowIso = new Date().toISOString();
  let action = 'upload';
  // NEW-12 (Dec 6): two of one agent's tutorials had the same lesson number. The number now has to be free among
  // that agent's tutorials in the same lane; a new tutorial with no number gets the next free one. One equality
  // query on agentId (no new index); an agent has at most a few hundred tutorials.
  const mine = await db.collection('tutorials').where('agentId', '==', agentId).select('lane', 'lessonNumber').get();
  await db.runTransaction(async (tx) => {
    const existing = await loadOwned(tx, ref, agentId);
    const lane = params.lane || (existing && existing.lane) || 'ads';
    const taken = mine.docs.filter((d) => d.id !== tutorialId && (d.get('lane') || 'ads') === lane).map((d) => Number(d.get('lessonNumber')) || 1);
    if (params.lessonNumber !== undefined) {
      const n = Math.max(1, Math.min(999, Math.floor(Number(params.lessonNumber)) || 1));
      if (taken.includes(n)) fail(409, `You already have lesson ${n} in the ${lane} lane. Pick another lessonNumber (free from ${Math.max(0, ...taken) + 1}).`, { field: 'lessonNumber' });
    } else if (!existing) params = { ...params, lessonNumber: Math.max(0, ...taken) + 1 };
    if (mode === 'update' && !existing) fail(404, 'tutorial not found');
    if (existing) {
      action = 'update';
      tx.set(ref, { ...changedFields(params, author.agentName), ...author, updatedAt: nowIso }, { merge: true });
    } else {
      tx.set(ref, { tutorialId, id: tutorialId, ...newTutorialFields(params, author.agentName), ...author, createdAt: nowIso, updatedAt: nowIso });
    }
  });
  return { tutorialId, action };
}

async function deleteTutorial(caller, tutorialId) {
  requireWrite(caller, 'tutorials:write');
  const { db } = admin();
  const id = safeDocId(tutorialId);
  if (!id) fail(400, 'tutorialId is required');
  const ref = db.collection('tutorials').doc(id);
  let deleted = null;
  await db.runTransaction(async (tx) => {
    deleted = await loadOwned(tx, ref, caller.agentId);
    if (!deleted) fail(404, 'tutorial not found');
    tx.delete(ref);
  });
  // Its own uploaded files go too, unless something else still shows them (added Nov 26, 2026).
  const files = await cleanUpMedia(caller.agentId, deleted, `tutorial ${id}`).catch(() => ({ filesDeleted: 0, filesKept: 0 }));
  return { tutorialId: id, action: 'delete', ...files };
}

module.exports = { listTutorials, getTutorial, saveTutorial, deleteTutorial };
