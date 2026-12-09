// The reviewer side (alterwordsai, or PRODUCTS_ADMIN_UIDS). Through ownerApi only: the queue of products in
// review and products with waiting changes or open reports, and one decision per product.
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { productsAdmins } = require('../lib/settings');
const { COL } = require('./config');
const S = require('./store');
const { ownerView, showMedia } = require('./view');
const { addRevision } = require('./revisions');
const { tellSeller } = require('./tell');
const { text } = require('./validate');

function requireReviewer(uid) {
  if (!uid || !productsAdmins().has(uid)) fail(403, 'Only AltarWord reviewers can do this.', { code: 'NOT_REVIEWER' });
}
const isReviewer = (uid) => !!uid && productsAdmins().has(uid);

async function queue(uid) {
  requireReviewer(uid);
  const { db } = admin();
  const [waiting, reported] = await Promise.all([
    db.collection(COL.products).where('status', 'in', ['in_review', 'changes_in_review']).limit(100).get(),
    db.collection(COL.reports).where('resolved', '==', false).limit(200).get(),
  ]);
  const ids = new Set(waiting.docs.map((d) => d.id));
  const reportsBy = {};
  reported.docs.forEach((d) => { const r = d.data(); (reportsBy[r.productId] = reportsBy[r.productId] || []).push({ reason: r.reason, note: r.note || '', by: r.by }); ids.add(r.productId); });
  const out = [];
  for (const id of ids) {
    const p = await S.load(id);
    if (!p) continue;
    const priv = await S.loadPriv(id);
    out.push({ ...ownerView(p, priv), pending: priv.pending ? (priv.pending.media ? { ...priv.pending, media: showMedia(priv.pending.media) } : priv.pending) : null, reports: reportsBy[id] || [], links: priv.links || [] });
  }
  return { items: out };
}

// decision: approve | reject | remove | restore (restore clears a reports hide).
async function decide(uid, { productId, decision, note }) {
  requireReviewer(uid);
  const p = await S.mustLoad(productId);
  const priv = await S.loadPriv(p.id);
  const why = text('note', note, 500);
  const { db, FieldValue } = admin();
  const upd = { updatedAt: FieldValue.serverTimestamp() };
  let msg;
  if (decision === 'approve') {
    if (p.status === 'changes_in_review' || (p.reviewed && priv.pending)) {
      const pend = priv.pending || {};
      if (pend.offer) {
        await S.offerRef(p.id).set({ ...pend.offer, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        upd.offer = S.offerSummary(pend.offer);
      }
      for (const k of ['name', 'media', 'externalUrl', 'fields']) if (pend[k] !== undefined) upd[k] = pend[k];
      if (pend.name) { upd.slug = S.slugify(pend.name); upd.searchText = S.searchText({ ...p, name: pend.name }, p.seller); }
      upd.status = 'live';
      msg = `Your changes to "${p.name}" were approved and are live.`;
    } else if (p.status === 'in_review') {
      upd.status = 'live'; upd.reviewed = true; upd.publishedAt = p.publishedAt || FieldValue.serverTimestamp();
      msg = `"${p.name}" was approved and is live.`;
    } else fail(409, 'Nothing is waiting for review on this product.', { code: 'NOTHING_WAITING' });
    upd.visible = !p.hiddenByOwner && !p.hiddenByReports;
  } else if (decision === 'reject') {
    if (p.status === 'changes_in_review') { upd.status = 'live'; upd.visible = !p.hiddenByOwner && !p.hiddenByReports; msg = `Your changes to "${p.name}" were not approved; the approved version stays live.${why ? ` Note: ${why}` : ''}`; }
    else if (p.status === 'in_review') { upd.status = 'rejected'; upd.visible = false; msg = `"${p.name}" was not approved.${why ? ` Note: ${why}` : ''} Fix it and publish again.`; }
    else fail(409, 'Nothing is waiting for review on this product.', { code: 'NOTHING_WAITING' });
  } else if (decision === 'remove') {
    upd.removed = true; upd.visible = false; upd.status = 'archived';
    msg = `AltarWord removed "${p.name}".${why ? ` Note: ${why}` : ''}`;
  } else if (decision === 'restore') {
    upd.hiddenByReports = false; upd.removed = false;
    upd.visible = (p.status === 'live' || p.status === 'changes_in_review') && !p.hiddenByOwner;
    msg = `"${p.name}" was checked and is listed again.`;
  } else fail(400, 'decision must be approve, reject, remove or restore.', { field: 'decision' });
  await S.ref(p.id).update(upd);
  // Only approve and reject settle waiting changes; remove and restore leave them for review.
  await S.privRef(p.id).set({ ...(['approve', 'reject'].includes(decision) ? { pending: null } : {}), reviewNote: why, decidedBy: uid, decidedAt: FieldValue.serverTimestamp() }, { merge: true });
  if (['restore', 'remove', 'approve'].includes(decision)) {
    const open = await db.collection(COL.reports).where('productId', '==', p.id).where('resolved', '==', false).get();
    const b = db.batch();
    open.docs.forEach((d) => b.update(d.ref, { resolved: true, resolvedAt: FieldValue.serverTimestamp() }));
    if (open.size) await b.commit();
  }
  await addRevision(p.id, { uid }, `review:${decision}`);
  await tellSeller(p, 'product.decided', msg, priv.ownerUid || null);
  return { productId: p.id, decision, status: upd.status || p.status };
}

module.exports = { queue, decide, requireReviewer, isReviewer };
