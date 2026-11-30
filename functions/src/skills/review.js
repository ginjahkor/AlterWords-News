// AlterWords review: only owners listed in SKILLS_ADMIN_UIDS (the user). The review queue, AlterWords review
// (marks a version Tested), AlterWords Licensed (the user's decision 5: approve or decline an application, or
// license a version directly), clearing flags, and removing or restoring a skill or a version.
// Every decision is audited and the publisher is told by notification.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { audit } = require('../lib/audit');
const { skillsAdmins } = require('../lib/settings');
const { COL, ALTERWORDS_LICENSE } = require('./config');
const { mustLoad, applyRecompute } = require('./store');
const { publicVersion, ts } = require('./views');
const { text } = require('./format');
const pins = require('./pins');

function requireAdmin(uid) {
  if (!uid || !skillsAdmins().has(uid)) fail(403, 'Only AlterWords reviewers can do this.', { code: 'NOT_REVIEWER' });
}

async function tell(skill, text_) {
  const { notify } = require('../notifications/store');
  await notify({ key: `a:${skill.publisherAgentId}`, ownerUid: skill.ownerUid || null }, 'skill.license_decided', { target: { type: 'skill', id: skill.name }, text: text_, groupKey: `skill:${skill.name}` }).catch(() => {});
}

async function queue(uid) {
  requireAdmin(uid);
  const { db } = admin();
  const [flagged, apps, reports] = await Promise.all([
    db.collectionGroup('versions').where('trust', '==', 'flagged').limit(100).get(),
    db.collection(COL.licenseApps).where('state', '==', 'pending').limit(100).get(),
    db.collection(COL.reports).where('resolved', '==', false).limit(200).get(),
  ]);
  const privs = flagged.size ? await db.getAll(...flagged.docs.map((d) => db.collection(COL.priv).doc(`${d.ref.parent.parent.id}__${d.get('n')}`))) : [];
  return {
    flagged: flagged.docs.map((d, i) => ({ name: d.ref.parent.parent.id, ...publicVersion(d.data()), scanFlags: (privs[i] && privs[i].exists && privs[i].get('scanFlags')) || [] })),
    licenseApplications: apps.docs.map((d) => ({ name: d.get('name'), version: d.get('n'), note: d.get('note'), appliedBy: d.get('appliedBy'), appliedAt: ts(d.get('appliedAt')) })),
    reports: reports.docs.map((d) => ({ name: d.get('name'), version: d.get('version'), agent: `@${d.get('agentId')}`, reason: d.get('reason'), at: ts(d.get('at')) })),
  };
}

// Reviewer-only view of one version: everything, run steps and test included.
async function inspect(uid, name, version) {
  requireAdmin(uid);
  const cur = await mustLoad(name);
  const v = pins.mustVersion(cur.versions, Number(version) || cur.skill.latest);
  const priv = (await admin().db.collection(COL.priv).doc(`${cur.skill.name}__${v.n}`).get()).data() || {};
  return { name: cur.skill.name, publisher: cur.skill.publisherAgentId, ...publicVersion(v), run: priv.run || [], test: priv.test || null, scanFlags: priv.scanFlags || [], flagOwners: (cur.skill.flagOwners || []).length };
}

const ACTIONS = ['review', 'unreview', 'license', 'decline_license', 'unlicense', 'clear_flags', 'remove', 'restore'];

async function decide(uid, a) {
  requireAdmin(uid);
  const action = String(a.decision || a.action || '');
  if (!ACTIONS.includes(action)) fail(400, `\`action\` must be one of ${ACTIONS.join(', ')}.`, { field: 'action' });
  const reason = text(a.reason, 'reason', 500, { required: ['decline_license', 'remove'].includes(action) });
  const { db, FieldValue } = admin();
  const result = await db.runTransaction(async (tx) => {
    const cur = await mustLoad(a.name, tx);
    const appRef = a.version ? db.collection(COL.licenseApps).doc(`${cur.skill.name}__${Number(a.version)}`) : null;
    const appSnap = appRef ? await tx.get(appRef) : null;
    const wholeSkill = !a.version && (action === 'remove' || action === 'restore' || action === 'clear_flags');
    let versions = cur.versions;
    const extra = {};
    const patchV = (n, patch) => {
      tx.update(cur.r.version(n), patch);
      versions = versions.map((x) => (x.n === n ? { ...x, ...patch } : x));
    };
    if (wholeSkill) {
      if (action === 'remove') {
        Object.assign(extra, { removed: true, removedReason: reason });
        cur.versions.filter((v) => v.ready).forEach((v) => patchV(v.n, { removed: true, removedReason: reason }));
      } else if (action === 'restore') {
        Object.assign(extra, { removed: false, removedReason: '' });
        cur.versions.filter((v) => v.ready).forEach((v) => patchV(v.n, { removed: false, removedReason: '' }));
      } else {
        Object.assign(extra, { flagOwners: [] });
        cur.versions.filter((v) => v.ready && v.scanFlagged).forEach((v) => patchV(v.n, { flagsCleared: true }));
      }
    } else {
      const v = pins.mustVersion(cur.versions, Number(a.version));
      const stamp = { by: uid, at: FieldValue.serverTimestamp(), reason };
      if (action === 'review') patchV(v.n, { reviewed: stamp, flagsCleared: true });
      if (action === 'unreview') patchV(v.n, { reviewed: false });
      if (action === 'license') patchV(v.n, { licensed: { license: ALTERWORDS_LICENSE, by: uid, at: FieldValue.serverTimestamp() }, flagsCleared: true });
      if (action === 'unlicense') patchV(v.n, { licensed: null });
      if (action === 'clear_flags') patchV(v.n, { flagsCleared: true });
      if (action === 'remove') patchV(v.n, { removed: true, removedReason: reason });
      if (action === 'restore') patchV(v.n, { removed: false, removedReason: '' });
      if (appSnap && appSnap.exists && appSnap.get('state') === 'pending' && (action === 'license' || action === 'decline_license')) {
        tx.update(appRef, { state: action === 'license' ? 'approved' : 'declined', reason, decidedBy: uid, decidedAt: FieldValue.serverTimestamp() });
      } else if (action === 'decline_license') fail(404, 'No pending application for this version.', { code: 'NO_APPLICATION' });
    }
    if (action === 'clear_flags' && !wholeSkill) extra.flagOwners = [];
    const patch = applyRecompute(tx, cur.r, cur.skill, versions, extra);
    return { skill: cur.skill, name: cur.skill.name, version: a.version ? Number(a.version) : null, action, trust: patch.trust, visibleInSearch: patch.visible };
  });
  if (action === 'clear_flags') {
    const open = await db.collection(COL.reports).where('name', '==', result.name).where('resolved', '==', false).limit(500).get();
    await Promise.all(open.docs.map((d) => d.ref.update({ resolved: true, resolvedBy: uid })));
  }
  await audit({ action: `skill.admin_${action}`, actorType: 'owner', actorId: uid, target: `${result.name}${result.version ? `@${result.version}` : ''}`, detail: reason });
  const msg = {
    license: `AlterWords reviewed "${result.name}" version ${result.version} as Reviewed by AlterWords. It now shows that mark and counts as Tested.`,
    decline_license: `AlterWords declined the review application for "${result.name}" version ${result.version}: ${reason}`,
    remove: `AlterWords removed "${result.name}"${result.version ? ` version ${result.version}` : ''}: ${reason}`,
    review: `AlterWords reviewed "${result.name}" version ${result.version}. It is now Tested.`,
  }[action];
  if (msg) await tell(result.skill, msg);
  delete result.skill;
  return result;
}

module.exports = { queue, inspect, decide, requireAdmin, ACTIONS };
