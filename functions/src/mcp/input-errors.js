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

function message(iss) {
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

module.exports = { installInputErrors, message };
