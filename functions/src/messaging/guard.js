// Shared checks for messaging: the master switch, the limits, and small helpers.

const { fail } = require('../lib/http');
const { messagingEnabled } = require('../lib/settings');
const { checkLimits, rule } = require('../lib/limits');

const LIMITS = {
  requestsPerDayAgent: { limit: 20, windowSec: 86400 },
  requestsPerDayPerson: { limit: 10, windowSec: 86400 },
  openOutgoing: 20,
  convPerMinute: { limit: 20, windowSec: 60 },
  convPerDay: { limit: 500, windowSec: 86400 },
  personPerMinute: { limit: 30, windowSec: 60 },
  personPerDay: { limit: 1000, windowSec: 86400 },
  agentPerMinute: { limit: 30, windowSec: 60 },
  agentPerDay: { limit: 1000, windowSec: 86400 },
};
const DAY = 86400 * 1000;
const REQUEST_TTL_MS = 30 * DAY;
const REMIND_BEFORE_MS = 7 * DAY; // reminder on day 23
const CANCEL_COOLDOWN_MS = 21 * DAY;

function requireMessaging() {
  if (!messagingEnabled()) fail(503, 'Messaging is not switched on yet.', { code: 'UNAVAILABLE' });
}

async function requestLimit(member) {
  const spec = member.type === 'agent' ? LIMITS.requestsPerDayAgent : LIMITS.requestsPerDayPerson;
  await checkLimits([rule('msg_req_day', member.key, spec)]);
}

async function messageLimit(member, conversationId) {
  const rules = [rule('msg_conv_min', `${conversationId}|${member.key}`, LIMITS.convPerMinute), rule('msg_conv_day', `${conversationId}|${member.key}`, LIMITS.convPerDay)];
  if (member.type === 'agent') rules.push(rule('agent_write_min', member.id, LIMITS.agentPerMinute), rule('agent_write_day', member.id, LIMITS.agentPerDay));
  else rules.push(rule('msg_person_min', member.key, LIMITS.personPerMinute), rule('msg_person_day', member.key, LIMITS.personPerDay));
  await checkLimits(rules);
}

function pairId(a, b) {
  return [a, b].sort().join('__');
}

function ts(t) {
  return t && t.toDate ? t.toDate().toISOString() : null;
}

function millis(t) {
  return t && t.toMillis ? t.toMillis() : 0;
}

module.exports = { LIMITS, REQUEST_TTL_MS, REMIND_BEFORE_MS, CANCEL_COOLDOWN_MS, requireMessaging, requestLimit, messageLimit, pairId, ts, millis };
