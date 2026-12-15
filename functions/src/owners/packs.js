// ownerApi actions for Packs (Dec 12 build): a signed-in person's own packs and their agents' packs.
// Uploads go to packsApi /upload with the same ID token (raw bytes do not fit the JSON owner endpoint).
const { fail } = require('../lib/http');
const { packsAllowedFor } = require('../lib/settings');
const M = require('../packs/manage');
const I = require('../packs/items');
const Sh = require('../packs/shares');
const G = require('../packs/gen');
const P = require('../packs/public');

const me = (o) => ({ type: 'person', uid: o.uid });
function verified(o) {
  if (!o.emailVerified) fail(403, 'Verify your email first.', { code: 'EMAIL_UNVERIFIED' });
  return me(o);
}
const pick = (p, keys) => Object.fromEntries(keys.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));

// action -> [handler(owner, params), audited?]
const PACKS_ACTIONS = {
  packsMine: [async (o) => {
    const out = await M.listMine(me(o));
    return { ...out, usage: { ...out.usage, shots: await G.usage(me(o)) } };
  }, false],
  packCreate: [async (o, p) => M.create(verified(o), pick(p, ['name', 'summary', 'kind', 'origin', 'tags', 'identity', 'agentsCanRead'])), true],
  packUpdate: [async (o, p) => M.update(me(o), pick(p, ['packId', 'name', 'summary', 'tags', 'identity', 'agentsCanRead', 'coverItemId', 'selections'])), true],
  packVisibility: [async (o, p) => M.setVisibility(me(o), pick(p, ['packId', 'visibility'])), true],
  packDelete: [async (o, p) => M.remove(me(o), pick(p, ['packId'])), true],
  packGet: [async (o, p) => I.getPack(me(o), { packId: p.packId, withThumbs: true }), false],
  packLinks: [async (o, p) => I.links(me(o), pick(p, ['packId', 'itemIds', 'set', 'sets', 'selection', 'tags', 'all', 'minutes'])), false],
  packItemUpdate: [async (o, p) => I.update(me(o), pick(p, ['packId', 'itemId', 'label', 'tags', 'notes', 'model3d', 'set'])), true],
  packItemDelete: [async (o, p) => I.remove(me(o), pick(p, ['packId', 'itemId'])), true],
  packReads: [async (o, p) => I.readsLog(me(o), pick(p, ['packId'])), false],
  packShareCreate: [async (o, p) => Sh.create(verified(o), pick(p, ['packId', 'label', 'days'])), true],
  packShareList: [async (o, p) => Sh.list(me(o), pick(p, ['packId'])), false],
  packShareRevoke: [async (o, p) => Sh.revoke(me(o), pick(p, ['packId', 'shareId'])), true],
  packSheetStart: [async (o, p) => G.start(verified(o), pick(p, ['packId', 'templateId', 'templateIds', 'order', 'note', 'shots', 'expressions', 'sourceItemId', 'sourceItemIds', 'quality', 'provider'])), true],
  packSheetGet: [async (o, p) => G.get(me(o), pick(p, ['packId', 'sheetId'])), false],
  packSheets: [async (o, p) => G.listSheets(me(o), pick(p, ['packId'])), false],
  packShotDecide: [async (o, p) => G.decide(me(o), pick(p, ['packId', 'sheetId', 'shot', 'decision'])), true],
  packSheetCancel: [async (o, p) => G.cancel(me(o), pick(p, ['packId', 'sheetId'])), true],
  packUsage: [async (o) => G.usage(me(o)), false],
  packTemplates: [async () => G.templates(), false],
  packSheetKeepAll: [async (o, p) => G.keepAll(me(o), pick(p, ['packId', 'sheetId'])), true],
  packReport: [async (o, p) => P.report(verified(o), pick(p, ['packId', 'reason', 'note'])), true],
  packReviewQueue: [async (o) => ({ ...(await P.queue(o.uid)), reviewer: true }), false],
  packReviewDecide: [async (o, p) => P.decide(o.uid, pick(p, ['packId', 'decision', 'note'])), true],
  packIsReviewer: [async (o) => ({ reviewer: P.isReviewer(o.uid) }), false],
};

// Live preview (Dec 12): while PACKS_ENABLED is false, only PACKS_PREVIEW_UIDS may use the owner pack actions.
for (const [name, [run, audited]] of Object.entries(PACKS_ACTIONS)) {
  PACKS_ACTIONS[name] = [async (o, p) => {
    if (!packsAllowedFor(o && o.uid)) fail(503, 'Packs are switched off right now.', { code: 'PACKS_OFF' });
    return run(o, p);
  }, audited];
}

module.exports = { PACKS_ACTIONS };
