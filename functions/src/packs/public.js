// The public gallery, reports and the reviewer queue.
// Public packs show straight away. Three reports from different people or agents hide a pack until a reviewer
// looks at it (the plan's recommendation, used because the user left this to the plan). A reviewer can put it
// back or keep it hidden and private. Reviewers: PACKS_ADMIN_UIDS, else the Skills reviewers.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { checkLimits, rule } = require('../lib/limits');
const { packsAdmins, packsPublicEnabled } = require('../lib/settings');
const { COL, LIMITS, RATES, REPORT_REASONS } = require('./config');
const S = require('./store');
const M = require('./manage');
const I = require('./items');

async function listPublic({ q, tag, limit } = {}) {
  M.on();
  if (!packsPublicEnabled()) return { packs: [], publicOn: false };
  const n = Math.max(1, Math.min(60, Number(limit) || 48));
  const snap = await admin().db.collection(COL.packs).where('visibility', '==', 'public').where('status', '==', 'active').orderBy('publishedAt', 'desc').limit(LIMITS.listMax).get();
  let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const query = String(q || '').toLowerCase().trim().slice(0, 80);
  if (query) rows = rows.filter((p) => query.split(/\s+/).every((w) => String(p.searchText || '').includes(w)));
  const t = tag ? S.tags('tag', [tag], 1)[0] : '';
  if (t) rows = rows.filter((p) => (p.tags || []).includes(t));
  rows = rows.slice(0, n);
  const out = [];
  for (const p of rows) {
    const v = S.packView(p, 'read');
    if (p.coverItemId) {
      const c = await S.loadItem(p.id, p.coverItemId);
      if (c) v.coverUrl = I.thumbLink(p, c, { type: 'public' });
    }
    out.push(v);
  }
  return { packs: out, publicOn: true };
}

function isReviewer(uid) {
  return !!uid && packsAdmins().has(uid);
}

// who: a signed-in person or an agent. Only public packs can be reported. One report per reporter per pack.
async function report(who, { packId, reason, note }) {
  M.on();
  const reporter = M.whoKey(who);
  await checkLimits([rule('packs_report_day', reporter, RATES.reportDay)]);
  const pack = await S.mustLoadPack(packId);
  if (pack.visibility !== 'public') fail(404, 'Only public packs can be reported.', { code: 'NOT_FOUND' });
  if (!REPORT_REASONS.includes(reason)) S.bad('reason', `must be one of: ${REPORT_REASONS.join(', ')}.`);
  const { db, FieldValue } = admin();
  const ref = db.collection(COL.reports).doc(`${pack.id}_${reporter.replace(/[^\w:-]/g, '')}`);
  const fresh = await db.runTransaction(async (tx) => {
    const [r, p] = await Promise.all([tx.get(ref), tx.get(S.packRef(pack.id))]);
    if (r.exists) return false;
    tx.set(ref, { packId: pack.id, reporter, reason, note: S.text('note', note, 500), open: true, at: FieldValue.serverTimestamp() });
    const count = (p.get('reportCount') || 0) + 1;
    const patch = { reportCount: count };
    if (count >= LIMITS.reportsToHide && p.get('status') === 'active') Object.assign(patch, { status: 'hidden', hiddenReason: 'Hidden while reports are reviewed.' });
    tx.update(S.packRef(pack.id), patch);
    return true;
  });
  return { reported: true, already: !fresh };
}

async function queue(uid) {
  M.on();
  if (!isReviewer(uid)) fail(403, 'Only pack reviewers can see this.', { code: 'NOT_REVIEWER' });
  const { db } = admin();
  const reps = await db.collection(COL.reports).where('open', '==', true).limit(300).get();
  const by = {};
  for (const d of reps.docs) (by[d.get('packId')] = by[d.get('packId')] || []).push({ reason: d.get('reason'), note: d.get('note') || '', at: S.iso(d.get('at')) });
  const ids = Object.keys(by).slice(0, 100);
  const snaps = ids.length ? await db.getAll(...ids.map((id) => S.packRef(id))) : [];
  const rows = snaps.filter((s) => s.exists).map((s) => ({ ...S.packView({ id: s.id, ...s.data() }, 'read'), reportCount: s.get('reportCount') || 0, reports: by[s.id] }));
  rows.sort((a, b) => b.reportCount - a.reportCount);
  return { queue: rows };
}

// decision: 'restore' (back to public, reports closed) or 'hide' (hidden and private; the owner keeps it).
async function decide(uid, { packId, decision, note }) {
  M.on();
  if (!isReviewer(uid)) fail(403, 'Only pack reviewers can do this.', { code: 'NOT_REVIEWER' });
  const pack = await S.mustLoadPack(packId);
  if (!['restore', 'hide'].includes(decision)) S.bad('decision', "must be 'restore' or 'hide'.");
  const { db, FieldValue } = admin();
  const reps = await db.collection(COL.reports).where('packId', '==', pack.id).where('open', '==', true).get();
  const b = db.batch();
  reps.docs.forEach((d) => b.update(d.ref, { open: false, decision, decidedBy: uid, decidedAt: FieldValue.serverTimestamp() }));
  if (decision === 'restore') b.update(S.packRef(pack.id), { status: 'active', reportCount: 0, hiddenReason: '', updatedAt: FieldValue.serverTimestamp() });
  else b.update(S.packRef(pack.id), { status: 'hidden', visibility: 'private', hiddenReason: S.text('note', note, 300) || 'Hidden by a reviewer.', updatedAt: FieldValue.serverTimestamp() });
  await b.commit();
  return { packId: pack.id, decision, closedReports: reps.size };
}

module.exports = { listPublic, report, queue, decide, isReviewer };
