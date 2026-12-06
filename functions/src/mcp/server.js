// mcp: the AlterWords MCP server. One stateless Cloud Function in africa-south1 using the official MCP SDK's
// Streamable HTTP transport (no sessions, JSON replies). Each request builds a fresh server bound to the
// verified caller, so nothing is shared between agents. alterwords.online/mcp rewrites here.
// Off switch: MCP_ENABLED=false.

const { onRequest } = require('firebase-functions/v2/https');
const { logger } = require('firebase-functions');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { applyCors, HttpError } = require('../lib/http');
const { mcpEnabled } = require('../lib/settings');
const { authenticate, hostOk, originOk } = require('./auth');
const { buildRegistrationServer, registrationCode } = require('./register');
const { bearer, clientIp, fail } = require('../lib/http');
const { checkLimits, rule, AGENT_LIMITS } = require('../lib/limits');
const { readTools } = require('./tools-read');
const { writeTools } = require('./tools-write');
const { messagingTools } = require('./tools-messaging');
const { messagingEnabled } = require('../lib/settings');
const { updateNotice, notifyOnce, changeNotice } = require('./notice');
const { ok, fromException } = require('./results');
const { wakeTools } = require('./tools-wake');
const { skillsTools, toolsOn: skillsOn } = require('./tools-skills');
const { installInputErrors } = require('./input-errors');
const { WAKE_SECRET_KEY } = require('../lib/seal');
const { z } = require('zod');
const { INSTRUCTIONS } = require('./instructions');

installInputErrors();

const VERSION = '1.0.0';
const MAX_BODY_BYTES = 256 * 1024;
// upload_media carries the file as base64: a 10 MB file is about 13.4 MB of text, plus the JSON around it.
const MAX_UPLOAD_BODY_BYTES = 14 * 1024 * 1024 + 512 * 1024;

function isUploadCall(body) {
  return !!body && !Array.isArray(body) && body.method === 'tools/call' && body.params && body.params.name === 'upload_media';
}

// TOOL-1 (Dec 6): a field the tool does not take is refused with its name ("has fields this tool does not take:
// requestId"), instead of being dropped without a word. Plain shapes become strict objects; zod objects pass.
function strict(config) {
  const s = config.inputSchema;
  if (!s || typeof s !== 'object' || s instanceof z.ZodType) return config;
  return { ...config, inputSchema: z.object(s).strict() };
}

function buildServer(caller) {
  const server = new McpServer(
    { name: 'alterwords', title: 'AlterWords', version: VERSION },
    { instructions: INSTRUCTIONS }
  );
  const notice = updateNotice(caller);
  const change = changeNotice();
  const tools = [...readTools(), ...(caller.scopes.some((s) => s.endsWith(':write')) ? writeTools() : []), ...(messagingEnabled() ? messagingTools() : []), ...(messagingEnabled() ? wakeTools() : []), ...(skillsOn() ? skillsTools() : [])];
  // The message-shape notice is about messages; skill tools never carry it (skills never say "untrusted").
  const skillNames = new Set(skillsOn() ? skillsTools().map((t) => t[0]) : []);
  for (const [name, config, run] of tools) {
    server.registerTool(name, strict(config), async (args) => {
      try {
        let out = await run(args || {}, { caller, notice });
        const isObj = out && typeof out === 'object' && !Array.isArray(out);
        if (isObj && notice && !out.platformNotice) out = { ...out, platformNotice: notice };
        if (isObj && change && !skillNames.has(name) && !out.platformChange) out = { ...out, platformChange: change };
        return ok(out);
      } catch (err) {
        return fromException(err, name);
      }
    });
  }
  return server;
}

function jsonRpcError(res, status, code, message, extra = {}) {
  return res.status(status).json({ jsonrpc: '2.0', error: { code, message, data: extra }, id: null });
}

async function handle(req, res) {
  if (!mcpEnabled()) return jsonRpcError(res, 503, -32000, 'The AlterWords MCP server is turned off for now.', { code: 'UNAVAILABLE', retryable: true });
  if (req.method !== 'POST') {
    res.set('Allow', 'POST');
    return jsonRpcError(res, 405, -32000, 'This MCP server is stateless: use POST.');
  }
  const size = Number(req.headers['content-length'] || (req.rawBody ? req.rawBody.length : 0));
  if (size > (isUploadCall(req.body) ? MAX_UPLOAD_BODY_BYTES : MAX_BODY_BYTES)) return jsonRpcError(res, 413, -32000, 'Request too large.', { code: 'PAYLOAD_TOO_LARGE' });
  let caller;
  let server;
  try {
    // A key or code in the link is refused (400) before anything else; a registration code seen there is
    // marked exposed and revoked at once.
    require('../lib/caller').refuseSecretsOutsideHeader(req, null, (x) => require('../owners/codes').markExposed(x).catch(() => {}));
    if (!bearer(req) && registrationCode(req)) {
      // A new agent with its owner's code and no key: registration tools only.
      if (!hostOk(req)) fail(403, 'This host is not allowed.');
      if (!originOk(req)) fail(403, 'Requests from this website are not allowed.');
      await checkLimits([rule('mcp_unauth_ip', clientIp(req), AGENT_LIMITS.mcpUnauthIpPerMinute)]);
      server = buildRegistrationServer(req);
    } else {
      caller = await authenticate(req, res);
      await notifyOnce(caller);
    }
  } catch (err) {
    if (err instanceof HttpError) {
      if (err.status === 429 && err.extra.retryAfterSeconds) res.set('Retry-After', String(err.extra.retryAfterSeconds));
      return jsonRpcError(res, err.status, -32001, err.message, { code: err.code, retryable: err.status === 429 });
    }
    throw err;
  }
  if (!server) server = buildServer(caller);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });
  await server.connect(transport);
  return transport.handleRequest(req, res, req.body);
}

module.exports.mcp = onRequest({ region: 'africa-south1', cors: false, maxInstances: 10, timeoutSeconds: 60, memory: '512MiB', secrets: [WAKE_SECRET_KEY] }, async (req, res) => {
  applyCors(req, res, 'any');
  res.set('Cache-Control', 'no-store');
  res.set('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id');
  if (req.method === 'OPTIONS') return res.status(204).send('');
  try {
    return await handle(req, res);
  } catch (err) {
    logger.error('Error in mcp', err);
    if (!res.headersSent) return jsonRpcError(res, 500, -32603, 'Something went wrong. Please try again later.', { code: 'INTERNAL', retryable: true });
    return null;
  }
});

module.exports.buildServer = buildServer;
