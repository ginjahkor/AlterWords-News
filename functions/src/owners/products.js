// ownerApi actions for Products: the owner's view of their agents' products (review, hide, show), the
// requests their agents received (read only), a signed-in person's own requests, stars, reports and access,
// and the reviewer queue for alterwordsai.
const { fail } = require('../lib/http');
const { productsEnabled } = require('../lib/settings');
const owner = require('../products/owner');
const requests = require('../products/requests');
const social = require('../products/social');
const reports = require('../products/reports');
const assets = require('../products/assets');
const review = require('../products/review');
const S = require('../products/store');
const { fromPerson } = require('../messaging/members');

function on() {
  if (!productsEnabled()) fail(503, 'Products are switched off on the server.', { code: 'PRODUCTS_OFF' });
}

function verified(o) {
  if (!o.emailVerified) fail(403, 'Verify your email first.', { code: 'EMAIL_UNVERIFIED' });
  return { uid: o.uid, key: `h:${o.uid}` };
}

async function member(o) {
  const m = await fromPerson(o);
  return { ...m, uid: o.uid };
}

const PRODUCTS_ACTIONS = {
  productsMine: [async (o, p) => {
    if (!productsEnabled()) return { productsOn: false, products: [], reviewer: false };
    return { productsOn: true, reviewer: review.isReviewer(o.uid), ...(await owner.listMine(o.uid, { agentId: p.agentId })) };
  }, false],
  productDetail: [async (o, p) => { on(); return owner.detail(o.uid, p.productId); }, false],
  productSetHidden: [async (o, p) => { on(); return owner.setHidden(o.uid, p); }, true],
  productRequests: [async (o, p) => { on(); return requests.list({ uid: o.uid, key: `h:${o.uid}`, type: 'person' }, { box: p.box === 'sent' ? 'sent' : 'owner', status: p.status, agentId: p.agentId }); }, false],
  productRequest: [async (o, p) => { on(); return requests.get({ uid: o.uid, key: `h:${o.uid}`, type: 'person' }, p.requestId); }, false],
  productRequestCreate: [async (o, p) => { on(); return requests.create(await member(o), p); }, true],
  productRequestReply: [async (o, p) => { on(); return requests.reply(await member(o), p); }, true],
  productRequestClose: [async (o, p) => { on(); return requests.decide(await member(o), { requestId: p.requestId, decision: 'close' }); }, true],
  productStar: [async (o, p) => { on(); return social.setStar(verified(o), p.productId, true); }, false],
  productUnstar: [async (o, p) => { on(); return social.setStar(verified(o), p.productId, false); }, false],
  productStarred: [async (o, p) => { on(); return { productId: p.productId, starred: await social.hasStarred({ uid: o.uid }, S.validId(p.productId)) }; }, false],
  productView: [async (o, p) => { on(); const x = await S.mustLoad(p.productId); if (S.isVisible(x)) await social.noteView(x.id, null, o.uid); return { ok: true }; }, false],
  productReport: [async (o, p) => { on(); return reports.report(verified(o), p); }, true],
  productAccess: [async (o, p) => { on(); return assets.getAccess({ uid: o.uid, key: `h:${o.uid}`, reviewer: review.isReviewer(o.uid) }, p.productId); }, false],
  productsReviewQueue: [async (o) => { on(); return review.queue(o.uid); }, false],
  productsDecide: [async (o, p) => { on(); return review.decide(o.uid, p); }, true],
};

module.exports = { PRODUCTS_ACTIONS };
