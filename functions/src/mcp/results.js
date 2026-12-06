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
const SAFE_EXTRA = ['checkId', 'missing', 'retryAfterSeconds', 'conversationId', 'state', 'answeredBy', 'answeredAt', 'field', 'allowed', 'requestId', 'seq', 'tool'];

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

function fromException(err, tool) {
  if (err instanceof HttpError) {
    return error(err.code, err.message, { status: err.status, tool, ...details(err.extra) });
  }
  logger.error(`MCP tool ${tool} failed`, err);
  return error('INTERNAL', 'Something went wrong. Please try again later.', { tool });
}

module.exports = { ok, error, fromException, RETRYABLE, HINTS };
