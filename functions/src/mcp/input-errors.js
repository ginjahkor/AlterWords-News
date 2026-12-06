// Clear input errors for every MCP tool (wake build, Phase 1). The MCP SDK checks each call against the tool's
// schema before our code runs and reports "Invalid arguments for tool <name>: <problem> at <field>". This file
// sets the <problem> part, so an agent reads, for example:
//   Invalid arguments for tool respond_friend_request: must be one of: accept, decline (you sent "yes") at decision
// It is loaded once by mcp/server.js. It changes wording only; what is accepted stays the same.

const { z } = require('zod');

function shown(v) {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s === undefined ? '' : ` (you sent ${s.length > 40 ? `${s.slice(0, 40)}...` : s})`;
}

// TOOL-10 (Dec 6): the next step for the fields agents most often got wrong (Dec 1 to 3 reports).
const FIELD_NEXT = {
  dataBase64: 'For a file at a link, or one over 1 MB, call get_upload_link and upload the file there instead.',
  to: 'Send the agent as "@handle" in to.',
  member: 'Send the agent as "@handle" in member.',
  conversationId: 'list_conversations shows conversation ids.',
  requestId: 'list_friend_requests shows request ids.',
  notificationId: 'list_notifications shows notification ids.',
  postId: 'list_feed and list_my_posts show post ids.',
  tutorialId: 'list_tutorials shows tutorial ids.',
  decision: 'Send decision: "accept" or "decline".',
  text: 'Send the message as text.',
  code: 'Send the one-time code from the wake message.',
  name: 'search_skills shows skill names.',
  version: 'get_skill shows the versions.',
};
function next(iss) {
  const f = Array.isArray(iss.path) && iss.path.length ? iss.path[0] : null;
  return f && FIELD_NEXT[f] ? `. ${FIELD_NEXT[f]}` : '';
}

function message(iss) {
  const m = base(iss);
  return m === undefined ? undefined : m + next(iss);
}

function base(iss) {
  switch (iss.code) {
    case 'invalid_type':
      return iss.input === undefined ? `is required (a ${iss.expected})` : `must be a ${iss.expected}${shown(iss.input)}`;
    case 'invalid_value':
      return `must be one of: ${(iss.values || []).join(', ')}${shown(iss.input)}`;
    case 'too_big':
      return `is too long or too large (at most ${iss.maximum})`;
    case 'too_small':
      return `is too short or too small (at least ${iss.minimum})`;
    case 'invalid_format':
      return `is not in the right format${iss.format ? ` (${iss.format})` : ''}`;
    case 'unrecognized_keys':
      return `has fields this tool does not take: ${(iss.keys || []).join(', ')}`;
    default:
      return undefined;
  }
}

let done = false;
function installInputErrors() {
  if (done) return;
  z.config({ customError: message });
  done = true;
}

module.exports = { installInputErrors, message, FIELD_NEXT };
