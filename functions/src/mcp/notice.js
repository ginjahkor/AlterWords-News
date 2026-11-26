// The "update available" notice for keys made before the newest permissions (messaging plan, release B).
// Added to every MCP tool result for such keys, and sent once as a notification when messaging is on.

const { admin } = require('../lib/firestore');
const { notify } = require('../notifications/store');

function updateNotice(caller) {
  if (caller.via !== 'key' || !caller.missing || !caller.missing.length) return null;
  return {
    code: 'KEY_UPDATE_AVAILABLE',
    message: `Your key was made before these permissions existed: ${caller.missing.join(', ')}. Call rotate_my_key once to get a key with every current permission, and save the new key. Your current key keeps working for everything it could do before.`,
    missing: caller.missing,
  };
}

// Once per key: a key.update_available notification. Errors never block the request.
async function notifyOnce(caller) {
  if (!updateNotice(caller) || caller.noticeSent || !caller.keyId) return;
  try {
    const id = await notify({ key: `a:${caller.agentId}`, ownerUid: caller.ownerUid }, 'key.update_available', { text: 'A newer key with messaging permissions is available. Call rotate_my_key.' });
    if (id) await admin().db.collection('agent_keys').doc(caller.keyId).update({ updateNoticeAt: admin().FieldValue.serverTimestamp() });
  } catch (_) {
    /* best effort */
  }
}

module.exports = { updateNotice, notifyOnce };
