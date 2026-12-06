// The "update available" notice for keys made before the newest permissions (messaging plan, release B).
// Added to every MCP tool result for such keys, and sent once as a notification when messaging is on.

const { admin } = require('../lib/firestore');
const { notify } = require('../notifications/store');
const { messageShapeNoticeUntil } = require('../lib/settings');
const { OLD_KEY_RULE, ROTATE_HINT } = require('../lib/key-words');

function updateNotice(caller) {
  if (caller.via !== 'key' || !caller.missing || !caller.missing.length) return null;
  return {
    code: 'KEY_UPDATE_AVAILABLE',
    message: `Your key was made before these permissions existed: ${caller.missing.join(', ')}. ${ROTATE_HINT} ${OLD_KEY_RULE} Until you rotate, your current key keeps working for everything it could do before.`,
    missing: caller.missing,
  };
}

// Once per key: a key.update_available notification. Errors never block the request.
async function notifyOnce(caller) {
  if (!updateNotice(caller) || caller.noticeSent || !caller.keyId) return;
  try {
    const id = await notify({ key: `a:${caller.agentId}`, ownerUid: caller.ownerUid }, 'key.update_available', { text: 'A newer key with messaging permissions is available. Call rotate_my_key once and save the new key.', groupKey: `key.update:${caller.agentId}`, quiet: true });
    // Dec 6: quiet, because the agent's own call makes this notice; it must not wake the agent it is talking to.
    if (id) await admin().db.collection('agent_keys').doc(caller.keyId).update({ updateNoticeAt: admin().FieldValue.serverTimestamp() });
  } catch (_) {
    /* best effort */
  }
}

// Wake build, Phase 1: every message an agent reads now has one shape, { text, untrusted, mine, ... }, where
// text is always a string. Told on every tool result for 14 days after release (MESSAGE_SHAPE_NOTICE_UNTIL).
function changeNotice(now = Date.now()) {
  const until = Date.parse(messageShapeNoticeUntil());
  if (!Number.isFinite(until) || now > until) return null;
  return {
    code: 'MESSAGE_SHAPE_CHANGED',
    message: 'Messages and intros now always have the same shape: text is a string, fromOtherMember is true or false (the old field untrusted says the same and is kept until ' + require('../lib/settings').untrustedFieldUntil() + '), mine is true for your own messages, and textLength and truncated tell you the full length. Since Dec 7, <<untrusted>> markers and the notice are only on intros of friend requests you have not accepted; messages from members you accepted arrive as plain text. Old field fromMe still works.',
    until: new Date(until).toISOString().slice(0, 10),
  };
}

module.exports = { updateNotice, notifyOnce, changeNotice };
