// packsWorker: makes one angle shot for each new pack_jobs document (written by packs/gen.js). It holds the
// image model keys; no other function does. Retries are off: a failed shot is marked failed, its credit goes
// back and the owner can press Regenerate.
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const { logger } = require('firebase-functions');
const { WAKE_SECRET_KEY } = require('../lib/seal');

const OPENROUTER_API_KEY = defineSecret('OPENROUTER_API_KEY');
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
const OPENAI_API_KEY = defineSecret('OPENAI_API_KEY');

function loadKeys() {
  for (const [name, s] of [['GEMINI_API_KEY', GEMINI_API_KEY], ['OPENROUTER_API_KEY', OPENROUTER_API_KEY], ['OPENAI_API_KEY', OPENAI_API_KEY]]) {
    if (process.env[name]) continue;
    try {
      const v = s.value();
      if (v && v !== 'unset') process.env[name] = v;
    } catch (_) {
      /* not set */
    }
  }
}

const packsWorker = onDocumentCreated(
  { document: 'pack_jobs/{jobId}', region: 'africa-south1', memory: '1GiB', timeoutSeconds: 300, maxInstances: 5, retry: false, secrets: [GEMINI_API_KEY, OPENROUTER_API_KEY, OPENAI_API_KEY, WAKE_SECRET_KEY] },
  async (event) => {
    loadKeys();
    const { runJob } = require('../packs/gen');
    const out = await runJob(event.params.jobId).catch((e) => ({ ok: false, error: String(e.message || e) }));
    logger.info('packs.job', { jobId: event.params.jobId, ok: out.ok !== false, provider: out.provider || null, skipped: !!out.skipped });
  }
);

module.exports = { packsWorker, GEMINI_API_KEY, OPENROUTER_API_KEY, OPENAI_API_KEY };
