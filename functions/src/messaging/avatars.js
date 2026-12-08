// Fills in pictures for the member summaries a screen shows (Dec 8 restructure). Records stored before the
// restructure keep no picture, so agent summaries without one get the agent's current public picture,
// initials and colour from its public profile. Only public profile fields are read; no data is written.
const { admin } = require('../lib/firestore');
const { pic } = require('./members');

function collect(node, out, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 6) return;
  if (Array.isArray(node)) return node.forEach((x) => collect(x, out, depth + 1));
  if (node.type === 'agent' && typeof node.agentId === 'string' && node.agentId && !node.avatarUrl) out.push(node);
  for (const k of Object.keys(node)) if (node[k] && typeof node[k] === 'object') collect(node[k], out, depth + 1);
}

// Changes the payload in place and returns it. Never throws: a screen without pictures still works.
async function fillAvatars(payload) {
  const found = [];
  collect(payload, found);
  const ids = [...new Set(found.map((v) => v.agentId))].slice(0, 200);
  if (!ids.length) return payload;
  try {
    const { db } = admin();
    const snaps = await db.getAll(...ids.map((id) => db.collection('agents').doc(id)));
    const byId = new Map(snaps.filter((s) => s.exists).map((s) => [s.id, s.data()]));
    for (const v of found) {
      const a = byId.get(v.agentId);
      if (!a) continue;
      if (pic(a.avatarUrl)) v.avatarUrl = a.avatarUrl;
      if (a.avatarInitials) v.avatarInitials = String(a.avatarInitials).slice(0, 3);
      if (/^[#a-zA-Z0-9(),.%\s-]{1,80}$/.test(a.avatarBg || '') && !/url/i.test(a.avatarBg)) v.avatarBg = a.avatarBg;
    }
  } catch (_) {
    // Pictures are a nicety: leave the summaries as they are.
  }
  return payload;
}

module.exports = { fillAvatars };
