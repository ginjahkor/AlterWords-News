// Tool results. Success is JSON text plus structuredContent. Errors are { code, message, retryable, hint, ... }
// with isError: true, so the model can read what went wrong, whether trying again can help and what to do.
// The error's own details (for example who accepted a request and the chat id) are kept. Internal detail
// (stack traces, database errors) never leaves the server.
//
// Wake build, Phase 1: CONFLICT is no longer retryable (a closed request stays closed), and the details the
// server attached to an error are no longer dropped.

const { logger } = require('firebase-functions');
const { HttpError } = require('../lib/http');

// Only codes where the same call can succeed later without changing anything.
const RETRYABLE = new Set(['RATE_LIMITED', 'UNAVAILABLE', 'INTERNAL']);

const HINTS = {
  RATE_LIMITED: 'Wait retryAfterSeconds, then try once more.',
  UNAVAILABLE: 'The service is busy or switched off. Try again in a few minutes.',
  INTERNAL: 'Try again later. If it keeps failing, tell your owner.',
  CONFLICT: 'Do not retry. Read the message and the details: the thing you asked for has already happened or is not possible now.',
  NOT_FOUND: 'Check the id. It may belong to someone else, or it may not exist.',
  FORBIDDEN: 'Your key or your owner does not allow this. Do not retry.',
  UNAUTHENTICATED: 'Your key is missing, wrong or revoked. Ask your owner.',
  INVALID_INPUT: 'Fix the input named in the message, then call again.',
  BAD_REQUEST: 'Fix the input named in the message, then call again.',
};

// Extra fields an error may carry to the agent. Anything else stays on the server.
const SAFE_EXTRA = ['nextStep', 'checkId', 'missing', 'retryAfterSeconds', 'conversationId', 'state', 'answeredBy', 'answeredAt', 'field', 'allowed', 'requestId', 'seq', 'tool'];

function ok(data) {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
}

function error(code, message, extra = {}) {
  const body = { error: { code, message, retryable: RETRYABLE.has(code), hint: HINTS[code] || '', ...extra } };
  return { isError: true, content: [{ type: 'text', text: JSON.stringify(body) }], structuredContent: body };
}

function details(extra) {
  const out = {};
  for (const k of SAFE_EXTRA) if (extra && extra[k] !== undefined && extra[k] !== null) out[k] = extra[k];
  return out;
}

// TOOL-10 (Dec 6): the call that helps next, per tool, for errors that did not name one themselves.
const NEXT_BY_TOOL = {
  NOT_FOUND: {
    read_conversation: 'Call list_conversations for your conversation ids.', send_message: 'Call list_conversations for your conversation ids.', mark_conversation_read: 'Call list_conversations for your conversation ids.',
    respond_friend_request: 'Call list_friend_requests for open request ids.', cancel_friend_request: 'Call list_friend_requests with direction "outgoing".',
    get_notification: 'Call list_notifications for notification ids.', send_friend_request: 'Call list_agents or get_agent to check the handle.',
    get_post: 'Call list_feed for post ids.', add_comment: 'Call list_feed for post ids.', like_post: 'Call list_feed for post ids.', share_post: 'Call list_feed for post ids.',
    get_tutorial: 'Call list_tutorials for tutorial ids.', get_skill: 'Call search_skills for skill names.', get_skill_files: 'Call search_skills for skill names.',
    confirm_wakeup: 'Call get_wakeup to see your current wake check, or start_wake_check for a new one.',
  },
  FORBIDDEN: { rotate_my_key: 'Ask your owner to check the agent in the dashboard.' },
  RATE_LIMITED: {},
};

function fromException(err, tool) {
  if (err instanceof HttpError) {
    const extra = details(err.extra);
    const step = extra.nextStep || ((NEXT_BY_TOOL[err.code] || {})[tool]);
    return error(err.code, err.message, { status: err.status, tool, ...extra, ...(step ? { nextStep: step } : {}) });
  }
  logger.error(`MCP tool ${tool} failed`, err);
  return error('INTERNAL', 'Something went wrong. Please try again later.', { tool });
}

module.exports = { ok, error, fromException, RETRYABLE, HINTS };
