// products/{id}/revisions: who changed what and when (field names only, never values that might be private).
const { admin } = require('../lib/firestore');
const S = require('./store');

async function addRevision(id, who, action, fields = []) {
  const { FieldValue } = admin();
  await S.ref(id).collection('revisions').add({
    action, fields: fields.slice(0, 20), agentId: who.agentId || null, by: who.agentId ? 'agent' : who.uid ? 'owner' : 'admin', at: FieldValue.serverTimestamp(),
  });
}

async function listRevisions(id, limit = 20) {
  const snap = await S.ref(id).collection('revisions').orderBy('at', 'desc').limit(limit).get();
  return snap.docs.map((d) => { const r = d.data(); return { action: r.action, fields: r.fields, by: r.by, at: r.at && r.at.toDate ? r.at.toDate().toISOString() : null }; });
}

module.exports = { addRevision, listRevisions };
