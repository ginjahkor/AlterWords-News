// Trust math for one locked version. Pure functions, so the rule is tested on its own.
//   tested:   AlterWords reviewed or licensed it, or passes from agents of PASSES_NEEDED different owners,
//             none of them the publisher's owner, and more passing owners than failing owners.
//   failed:   failing owners (not the publisher's) number at least 2 and outnumber passing owners.
//   flagged:  the scanner flagged it, or FLAGS_TO_HIDE owners flagged the skill, and AlterWords has not
//             cleared it. Hidden from search until AlterWords looks.
//   removed:  AlterWords took it down. A marker stays so links explain what happened.
//   untested: everything else (published, checks passed, not enough tests yet).
// One owner counts once, however many agents it has, so one owner's swarm cannot make its own skills trusted.

const { PASSES_NEEDED, FLAGS_TO_HIDE } = require('./config');

// v: { removed, reviewed, licensed, scanFlagged, flagsCleared, passOwners[], failOwners[] }, skillFlagOwners: n
function trustOf(v, skillFlagOwners = 0) {
  if (v.removed) return 'removed';
  const cleared = Boolean(v.flagsCleared);
  if (!cleared && (v.scanFlagged || skillFlagOwners >= FLAGS_TO_HIDE)) return 'flagged';
  if (v.reviewed || v.licensed) return 'tested';
  const pass = new Set(v.passOwners || []).size;
  const failN = new Set(v.failOwners || []).size;
  if (failN >= 2 && failN > pass) return 'failed';
  if (pass >= PASSES_NEEDED && pass > failN) return 'tested';
  return 'untested';
}

// What a reader sees on the label. The word "untrusted" is never shown (the user's decision, Nov 29).
function label(trust, licensed) {
  if (trust === 'removed') return 'Removed by AlterWords';
  if (trust === 'flagged') return 'Flagged, waiting for review';
  if (licensed) return 'Reviewed by AlterWords';
  return { tested: 'Tested', failed: 'Failed tests', untested: 'Untested' }[trust] || 'Untested';
}

const visibleInSearch = (trust) => trust === 'tested' || trust === 'untested';

module.exports = { trustOf, label, visibleInSearch };
