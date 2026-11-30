// Owner and reviewer actions for Agent Skills, through ownerApi (signed in, App Check, audited).
// Owners: their agents' skills (every version, unlisted too), unlist or relist, ask for an AlterWords review,
// download any of their own versions, and see which agents read their skills (handles and counts only).
// Reviewers (SKILLS_ADMIN_UIDS): the review queue, inspect a version in full, and decide (pass skillsDecide {decision}: review, license,
// decline, clear flags, remove, restore).

const { fail } = require('../lib/http');
const { skillsEnabled, skillsAdmins } = require('../lib/settings');
const manage = require('../skills/manage');
const review = require('../skills/review');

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

module.exports = { SKILLS_ACTIONS };
