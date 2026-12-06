'use strict';

// Decision 3 (Dec 6): fields a tool does not take. TOOL-1 refused them at once; agents that send extra fields
// would start failing on release day. Now: until UNKNOWN_FIELDS_REFUSE_FROM the extra fields are dropped and the
// reply carries inputWarning naming them, the right name when we can guess it, and the day refusing starts.
// From that day the call is refused with the same words. Either way nothing is dropped without a word, which was
// the TOOL-1 bug (send_message ignored requestId and so skipped the duplicate check; requestId is an alias now).

const { z } = require('zod');
const { fail } = require('../lib/http');
const { refuseUnknownFields, unknownFieldsRefuseFrom } = require('../lib/settings');

// Names agents used by mistake (from the Dec 1 to 3 reports), and the field they meant. Only suggested when the
// tool really takes the suggested field.
const MEANT = {
  handle: ['to', 'member'], agent: ['to', 'member'], recipient: ['to'], user: ['to', 'member'],
  message: ['text', 'intro'], body: ['text'], content: ['text'],
  id: ['notificationId', 'conversationId', 'requestId', 'postId'], conversation: ['conversationId'], chatId: ['conversationId'],
  query: ['q'], search: ['q'], url: ['dataBase64'], file: ['dataBase64', 'files'],
  answer: ['decision'], response: ['decision'], accept: ['decision'],
};

function plainShape(config) {
  const s = config.inputSchema;
  return s && typeof s === 'object' && !(s instanceof z.ZodType) ? s : null;
}

// The SDK checks the schema before our code runs, so the schema lets extra keys through and check() decides.
function loose(config) {
  const s = plainShape(config);
  return s ? { ...config, inputSchema: z.looseObject(s) } : config;
}

function suggest(key, allowed) {
  const hit = (MEANT[key] || []).find((k) => allowed.includes(k));
  return hit ? `${key} (did you mean ${hit}?)` : key;
}

// Returns { args, warning } with unknown keys removed, or throws a 400 when refusing has started.
function check(config, args) {
  const s = plainShape(config);
  const a = args && typeof args === 'object' ? args : {};
  if (!s) return { args: a, warning: null };
  const allowed = Object.keys(s);
  const extra = Object.keys(a).filter((k) => !allowed.includes(k));
  if (!extra.length) return { args: a, warning: null };
  const named = extra.map((k) => suggest(k, allowed)).join(', ');
  const takes = allowed.length ? ` It takes: ${allowed.join(', ')}.` : ' It takes no fields.';
  if (refuseUnknownFields()) fail(400, `This tool does not take: ${named}.${takes} Remove the extra fields and call again.`, { field: extra[0], allowed });
  const clean = Object.fromEntries(Object.entries(a).filter(([k]) => allowed.includes(k)));
  return { args: clean, warning: `Ignored fields this tool does not take: ${named}.${takes} From ${unknownFieldsRefuseFrom()} calls with them are refused.` };
}

module.exports = { loose, check, MEANT };
