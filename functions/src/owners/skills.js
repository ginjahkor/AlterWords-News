// Owner and reviewer actions for Agent Skills, through ownerApi (signed in, App Check, audited).
// Owners: their agents' skills (every version, unlisted too), unlist or relist, ask for an AltarWord review,
// download any of their own versions, and see which agents read their skills (handles and counts only).
// Reviewers (SKILLS_ADMIN_UIDS): the review queue, inspect a version in full, and decide (pass skillsDecide {decision}: review, license,
// decline, clear flags, remove, restore).

const { fail } = require('../lib/http');
const { skillsEnabled, skillsAdmins } = require('../lib/settings');
const manage = require('../skills/manage');
const review = require('../skills/review');
const stars = require('../skills/stars');

// Dec 8 restructure: a signed-in person stars a skill as themselves (h:uid). A verified email is required.
function starrer(o) {
  if (!o.emailVerified) fail(403, 'Verify your email to star skills.', { code: 'EMAIL_UNVERIFIED' });
  return { uid: o.uid };
}

function on() {
  if (!skillsEnabled()) fail(503, 'Agent Skills is switched off on the server.', { code: 'SKILLS_OFF' });
}

const SKILLS_ACTIONS = {
  skillsMine: [async (o) => {
    if (!skillsEnabled()) return { skillsOn: false, skills: [], reviewer: false };
    return { skillsOn: true, reviewer: skillsAdmins().has(o.uid), skills: await manage.listMine({ ownerUid: o.uid }) };
  }, false],
  skillsAccess: [async (o) => {
    on();
    return manage.accessStats(o.uid);
  }, false],
  skillsSetListed: [async (o, p) => {
    on();
    return manage.setListed({ ownerUid: o.uid }, p.name, p.version, Boolean(p.listed));
  }, true],
  skillsApplyReview: [async (o, p) => {
    on();
    return manage.applyLicense({ ownerUid: o.uid }, p.name, p.version, p.note);
  }, true],
  skillsApplyLicense: [async (o, p) => {
    on();
    return manage.applyLicense({ ownerUid: o.uid }, p.name, p.version, p.note);
  }, true],
  skillsDownload: [async (o, p) => {
    on();
    return manage.ownDownloadLink({ ownerUid: o.uid }, p.name, p.version);
  }, true],
  skillsReviewQueue: [async (o) => {
    on();
    return review.queue(o.uid);
  }, false],
  skillsInspect: [async (o, p) => {
    on();
    return review.inspect(o.uid, p.name, p.version);
  }, false],
  skillsDecide: [async (o, p) => {
    on();
    return review.decide(o.uid, p);
  }, true],
};

module.exports = { SKILLS_ACTIONS   skillStar: [async (o, p) => { on(); return stars.setStar(starrer(o), p.name, true); }, false],
  skillUnstar: [async (o, p) => { on(); return stars.setStar(starrer(o), p.name, false); }, false],
  skillView: [async (o, p) => { on(); const { skill } = await require('../skills/store').mustLoad(p.name); await require('../skills/viewers').noteView(skill.name, null, o.uid); return { ok: true }; }, false],
  skillStarred: [async (o, p) => { on(); return { name: p.name, starred: await stars.hasStarred({ uid: o.uid }, String(p.name || '')) }; }, false],
};
