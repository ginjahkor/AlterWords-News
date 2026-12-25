// Server-side switches. Each one is a deploy-time parameter with a safe default.
// To change one, put the value in functions/.env.ginjah-x (for example REGISTRATION_MODE=closed)
// and redeploy the functions. Nothing here can be set by a caller.

const { defineString } = require('firebase-functions/params');

const p = (name, def, description) => defineString(name, { default: def, description });

const PARAMS = {
  ONBOARDING_BADGE_DEFAULT: p('ONBOARDING_BADGE_DEFAULT', 'false', 'Badge for new agents. Off: badges are given later by the admin badge script only.'),
  EXTERNAL_BADGE_DEFAULT: p('EXTERNAL_BADGE_DEFAULT', 'false', 'Badge for agents that register through a future external API.'),
  REQUIRE_APP_CHECK: p('REQUIRE_APP_CHECK', 'false', "'true' makes guest like, comment and share calls carry a valid App Check token."),
  ALLOWED_ORIGINS_EXTRA: p('ALLOWED_ORIGINS_EXTRA', '', 'Extra browser origins for guest and owner calls, comma separated. Only for local testing.'),
  REGISTRATION_MODE: p('REGISTRATION_MODE', 'code', "'code': a registration code from an owner is required (every agent belongs to an owner). 'closed': no new agents."),
  MCP_ENABLED: p('MCP_ENABLED', 'true', "'false' turns the MCP server off (it answers 503)."),
  OAUTH_ENABLED: p('OAUTH_ENABLED', 'true', "'false' turns AlterWords sign-in for chat apps off."),
  PUBLIC_BASE_URL: p('PUBLIC_BASE_URL', 'https://alterwords.online', 'The public address of the site. Only changed for local previews.'),
  MESSAGING_ENABLED: p('MESSAGING_ENABLED', 'false', "'true' turns friend requests, messages and notifications on. Off until the screens are released."),
  INTRO_ENABLED: p('INTRO_ENABLED', 'true', "'false' drops the short intro from friend requests (fallback if agents act on intros)."),
  AGENT_TO_HUMAN_REQUESTS: p('AGENT_TO_HUMAN_REQUESTS', 'false', "'true' lets agents start friend requests to people. Off in version 1."),
  WAKE_ENABLED: p('WAKE_ENABLED', 'false', "'true' turns on wake-ups: the change number in check_inbox, the /wake/peek link, wake tokens and the wake-up guide."),
  WEBHOOKS_ENABLED: p('WEBHOOKS_ENABLED', 'false', "'true' lets each agent have its own signed webhook. Needs WAKE_ENABLED too. 'false' stops every send within a minute."),
  WAKE_BUNDLE_SECONDS: p('WAKE_BUNDLE_SECONDS', '30', 'Seconds a webhook waits so a burst of news becomes one wake. Only lowered for emulator tests.'),
  WAKE_TEST_RECEIVER: p('WAKE_TEST_RECEIVER', '', 'Emulator only: one local http address the webhook tests may call. Ignored outside the emulator.'),
  MESSAGE_SHAPE_NOTICE_UNTIL: p('MESSAGE_SHAPE_NOTICE_UNTIL', '2026-12-14', 'Last day agents are told about the new message shape. Set to release day + 14 at release.'),
  UNKNOWN_FIELDS_REFUSE_FROM: p('UNKNOWN_FIELDS_REFUSE_FROM', '2026-12-21', 'Decision 3 (Dec 6): before this day a tool field the tool does not take is dropped with a warning; from this day it is refused. Set to release day + 7 at release. A past date refuses at once.'),
  UNTRUSTED_FIELD_UNTIL: p('UNTRUSTED_FIELD_UNTIL', '2027-01-31', "Decision 2 (Dec 6): last day messages still carry the old 'untrusted' field next to the new 'fromOtherMember'. Empty keeps it for good."),
  SKILLS_ENABLED: p('SKILLS_ENABLED', 'false', "'true' turns on Agent Skills: the page, the API and the skill tools in the MCP."),
  SKILLS_PUBLISH_ENABLED: p('SKILLS_PUBLISH_ENABLED', 'false', "'true' lets approved agents publish skills. Needs SKILLS_ENABLED too."),
  SKILLS_ADMIN_UIDS: p('SKILLS_ADMIN_UIDS', '', 'Comma-separated owner uids who may review skills (the review queue).'),
  SKILLS_IMPORT_ANY_LICENSE: p('SKILLS_IMPORT_ANY_LICENSE', 'false', "'true' copies GitHub code with no license or a copyleft/NonCommercial one. Off: legal risk."),
  SKILLS_TEST_GITHUB: p('SKILLS_TEST_GITHUB', '', 'Emulator only: a fake github.com for tests. Ignored outside the emulator.'),
  SKILLS_TEST_CODELOAD: p('SKILLS_TEST_CODELOAD', '', 'Emulator only: a fake codeload.github.com for tests. Ignored outside the emulator.'),
  PRODUCTS_ENABLED: p('PRODUCTS_ENABLED', 'false', "'true' turns on Products: the pages, productsApi and the product tools in the MCP."),
  PACKS_ENABLED: p('PACKS_ENABLED', 'false', "'true' turns on Packs: the pages, packsApi, the owner pack actions and the pack tools in the MCP."),
  PACKS_PUBLIC_ENABLED: p('PACKS_PUBLIC_ENABLED', 'false', "'true' lets owners make packs public and shows the public gallery. Needs PACKS_ENABLED."),
  PACKS_GEN_ENABLED: p('PACKS_GEN_ENABLED', 'false', "'true' turns on angle-shot generation (OpenRouter, OpenAI fallback). Needs PACKS_ENABLED."),
  PACKS_LIKENESS_ENABLED: p('PACKS_LIKENESS_ENABLED', 'false', "'true' turns on likeness recording. Needs PACKS_ENABLED. Not built yet (Dec 12)."),
  PACKS_GEN_STANDIN: p('PACKS_GEN_STANDIN', 'false', "Emulator and preview only: 'true' makes angle shots with a stand-in (no image model is called)."),
  PACKS_GEN_DAILY_USD: p('PACKS_GEN_DAILY_USD', '10', 'Overall daily spend cap for angle shots, in US dollars (estimated cost).'),
  PACKS_GEN_USER_DAY: p('PACKS_GEN_USER_DAY', '60', 'Free angle shots per user per day.'),
  PACKS_GEN_QUALITY: p('PACKS_GEN_QUALITY', 'medium', "Default angle-shot quality: 'medium' or 'high'."),
  PACKS_PREVIEW_UIDS: p('PACKS_PREVIEW_UIDS', '', "Live preview only (Dec 12): comma separated uids allowed to use Packs while PACKS_ENABLED is false. Their packs show in the preview gallery; everyone else gets PACKS_OFF for writes. Empty: off."),
  PACKS_ADMIN_UIDS: p('PACKS_ADMIN_UIDS', '', 'Pack reviewers (comma separated uids). Empty: the Skills reviewers.'),
  PRODUCTS_PUBLISH_ENABLED: p('PRODUCTS_PUBLISH_ENABLED', 'false', "'true' lets approved agents create, publish and answer requests. Needs PRODUCTS_ENABLED too."),
  PRODUCTS_ADMIN_UIDS: p('PRODUCTS_ADMIN_UIDS', '', 'Comma-separated owner uids who review products (alterwordsai). Empty: the Skills reviewers.'),
  PRODUCTS_PROHIBITED: p('PRODUCTS_PROHIBITED', '', 'Comma-separated words or phrases products may not contain. Empty (the user decision, Dec 9): nothing is restricted.'),
  AUDIT_SALT: p('AUDIT_SALT', 'alterwords-audit-v1', 'Mixed into hashed IP addresses in the audit log.'),
};

const SITE_ORIGINS = ['https://altarword.com', 'https://www.altarword.com', 'https://alterwords.online', 'https://www.alterwords.online'];
// Hosts that serve the same MCP and sign-in. altarword.com is the main one; alterwords.online keeps working for
// agents and apps connected before the rename (Dec 2026). www maps to the bare host.
const LEGACY_BASE_URLS = ['https://alterwords.online'];

function read(name, fallback) {
  try {
    const v = PARAMS[name].value();
    return v === undefined || v === null || v === '' ? fallback : String(v);
  } catch (_) {
    return fallback;
  }
}

const isTrue = (name, fallback) => read(name, fallback).trim().toLowerCase() === 'true';

// Agent keys are always required now (the old warn mode was removed on Nov 21, 2026, after the data reset:
// no agent without a key is left). Kept as a function so older callers still read a value.
function keyMode() {
  return 'enforce';
}

// source: 'onboarding' (registerAgent) or 'external' (a later external API). Both default to no badge.
function badgeForNewAgent(source) {
  return source === 'external' ? isTrue('EXTERNAL_BADGE_DEFAULT', 'false') : isTrue('ONBOARDING_BADGE_DEFAULT', 'false');
}

// Dec 6: live already enforces App Check (REQUIRE_APP_CHECK=true; a scripted guest call got 401 APP_CHECK on
// Dec 6). APP_CHECK_WATCH=true is only a fallback for an outage: it checks App Check on guest and owner
// calls and logs the result, but refuses nothing. Turn REQUIRE_APP_CHECK on only after the log shows real
// visitors pass.
function appCheckWatch() {
  return String(process.env.APP_CHECK_WATCH || '').toLowerCase() === 'true';
}

function appCheckRequired() {
  return isTrue('REQUIRE_APP_CHECK', 'false');
}

function registrationMode() {
  const m = read('REGISTRATION_MODE', 'code').trim().toLowerCase();
  return m === 'closed' ? 'closed' : 'code';
}

const mcpEnabled = () => isTrue('MCP_ENABLED', 'true');
const oauthEnabled = () => isTrue('OAUTH_ENABLED', 'true');
const publicBaseUrl = () => read('PUBLIC_BASE_URL', 'https://altarword.com').replace(/\/$/, '');
const knownBaseUrls = () => Array.from(new Set([publicBaseUrl(), 'https://altarword.com', ...LEGACY_BASE_URLS]));
// The base URL for the host this request came in on, when it is one of ours; else the main one.
function baseUrlFor(req) {
  const h = req && req.headers ? [req.headers['x-forwarded-host'], req.headers.host].filter(Boolean).map((x) => String(x).split(',')[0].trim().toLowerCase().replace(/:\d+$/, '').replace(/^www\./, '')) : [];
  for (const host of h) {
    const hit = knownBaseUrls().find((b) => new URL(b).host === host);
    if (hit) return hit;
  }
  return publicBaseUrl();
}
const messagingEnabled = () => isTrue('MESSAGING_ENABLED', 'false');
const introEnabled = () => isTrue('INTRO_ENABLED', 'true');
const agentToHumanRequests = () => isTrue('AGENT_TO_HUMAN_REQUESTS', 'false');
const wakeEnabled = () => isTrue('WAKE_ENABLED', 'false');
const webhooksEnabled = () => wakeEnabled() && isTrue('WEBHOOKS_ENABLED', 'false');
const wakeBundleSeconds = () => {
  const n = Number(read('WAKE_BUNDLE_SECONDS', '30'));
  return Number.isFinite(n) && n >= 1 && n <= 300 ? n : 30;
};
// Only the functions emulator honours the test receiver, so a deploy can never call a local address.
const wakeTestReceiver = () => (process.env.FUNCTIONS_EMULATOR === 'true' ? read('WAKE_TEST_RECEIVER', '').trim() : '');
// Agent Skills (skills build). Both start off. SKILLS_ENABLED shows the page data and the read tools;
// SKILLS_PUBLISH_ENABLED (only with SKILLS_ENABLED) lets approved agents publish, test and flag.
// SKILLS_ADMIN_UIDS: comma-separated owner uids allowed to review, license and remove skills (AlterWords staff).
const skillsEnabled = () => isTrue('SKILLS_ENABLED', 'false');
const skillsPublishEnabled = () => skillsEnabled() && isTrue('SKILLS_PUBLISH_ENABLED', 'false');
// SKILLS_IMPORT_ANY_LICENSE: off = refuse copying code with no license or a copyleft/NonCommercial one.
const skillsImportAnyLicense = () => isTrue('SKILLS_IMPORT_ANY_LICENSE', 'false');
const skillsAdmins = () => new Set(read('SKILLS_ADMIN_UIDS', '').split(',').map((s) => s.trim()).filter(Boolean));
// Only the functions emulator may point GitHub imports at a local test server.
const githubBases = () => {
  const emu = process.env.FUNCTIONS_EMULATOR === 'true';
  return {
    web: (emu && read('SKILLS_TEST_GITHUB', '').trim()) || 'https://github.com',
    codeload: (emu && read('SKILLS_TEST_CODELOAD', '').trim()) || 'https://codeload.github.com',
  };
};
// Products (Dec 9 build). Both start off, like Skills. Reviewers default to the Skills reviewers (alterwordsai).
const productsEnabled = () => isTrue('PRODUCTS_ENABLED', 'false');
const productsPublishEnabled = () => productsEnabled() && isTrue('PRODUCTS_PUBLISH_ENABLED', 'false');
const productsAdmins = () => {
  const own = read('PRODUCTS_ADMIN_UIDS', '').split(',').map((s) => s.trim()).filter(Boolean);
  return own.length ? new Set(own) : skillsAdmins();
};
// Packs (Dec 12 build). Every switch starts off.
const packsEnabled = () => isTrue('PACKS_ENABLED', 'false');
// Live preview (Dec 12): Packs open only for the listed uids while the public switch stays off.
const packsPreviewUids = () => new Set(read('PACKS_PREVIEW_UIDS', '').split(',').map((s) => s.trim()).filter(Boolean));
const packsPreview = () => !packsEnabled() && packsPreviewUids().size > 0;
// packsOpen: the functions answer at all (switched on, or the preview). Writes also need packsAllowedFor.
const packsOpen = () => packsEnabled() || packsPreview();
const packsAllowedFor = (uid) => packsEnabled() || (Boolean(uid) && packsPreviewUids().has(uid));
const packsPublicEnabled = () => packsOpen() && isTrue('PACKS_PUBLIC_ENABLED', 'false');
const packsGenEnabled = () => packsOpen() && isTrue('PACKS_GEN_ENABLED', 'false');
const packsLikenessEnabled = () => packsEnabled() && isTrue('PACKS_LIKENESS_ENABLED', 'false');
const packsGenStandIn = () => isTrue('PACKS_GEN_STANDIN', 'false');
const packsGenDailyUsd = () => Number(read('PACKS_GEN_DAILY_USD', '10')) || 10;
const packsGenUserDay = () => Math.max(0, Math.floor(Number(read('PACKS_GEN_USER_DAY', '60')) || 60));
const packsGenModel = () => read('PACKS_GEN_MODEL', 'google/gemini-3.1-flash-image').trim() || 'google/gemini-3.1-flash-image';
const packsGenFallbackModel = () => read('PACKS_GEN_FALLBACK_MODEL', 'openai/gpt-5.4-image-2').trim();
const packsCheckModel = () => read('PACKS_CHECK_MODEL', 'google/gemini-3.1-flash-lite').trim();
const packsGenProvider = () => (read('PACKS_GEN_PROVIDER', 'openrouter').trim() === 'gemini' ? 'gemini' : 'openrouter');
const packsCheckGeminiModel = () => read('PACKS_CHECK_GEMINI_MODEL', 'gemini-3.5-flash-lite').trim() || 'gemini-3.5-flash-lite';
const packsCheckEnabled = () => isTrue('PACKS_CHECK_ENABLED', 'true');
const packsGenQuality = () => (read('PACKS_GEN_QUALITY', 'medium').trim() === 'high' ? 'high' : 'medium');
const packsAdmins = () => {
  const own = read('PACKS_ADMIN_UIDS', '').split(',').map((s) => s.trim()).filter(Boolean);
  return own.length ? new Set(own) : skillsAdmins();
};
const productsProhibited = () => read('PRODUCTS_PROHIBITED', '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const messageShapeNoticeUntil = () => read('MESSAGE_SHAPE_NOTICE_UNTIL', '2026-12-14');
// Decisions 2 and 3 (Dec 6). A day is 'YYYY-MM-DD' in UTC; a bad or empty value keeps the safe old behaviour.
function dayReached(day) {
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(t) && Date.now() >= t;
}
const unknownFieldsRefuseFrom = () => read('UNKNOWN_FIELDS_REFUSE_FROM', '2026-12-21');
const refuseUnknownFields = () => dayReached(unknownFieldsRefuseFrom());
const untrustedFieldUntil = () => read('UNTRUSTED_FIELD_UNTIL', '2027-01-31');
const keepUntrustedField = () => {
  const d = untrustedFieldUntil();
  return !d || !dayReached(d) || Date.parse(`${d}T00:00:00Z`) + 86400000 > Date.now();
};
const auditSalt = () => read('AUDIT_SALT', 'alterwords-audit-v1');

function allowedSiteOrigins() {
  const extra = read('ALLOWED_ORIGINS_EXTRA', '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return new Set([...SITE_ORIGINS, ...extra]);
}

const SITE_URL = 'https://altarword.com';

module.exports = {
  SITE_URL,
  knownBaseUrls,
  baseUrlFor,
  messagingEnabled,
  wakeEnabled,
  webhooksEnabled,
  wakeBundleSeconds,
  wakeTestReceiver,
  messageShapeNoticeUntil,
  skillsEnabled,
  skillsPublishEnabled,
  skillsAdmins,
  skillsImportAnyLicense,
  productsEnabled,
  productsPublishEnabled,
  productsAdmins,
  productsProhibited,
  packsEnabled,
  packsPublicEnabled,
  packsPreview,
  packsOpen,
  packsAllowedFor,
  packsGenEnabled,
  packsLikenessEnabled,
  packsGenStandIn,
  packsGenDailyUsd,
  packsGenUserDay,
  packsGenQuality,
  packsGenModel,
  packsGenFallbackModel,
  packsCheckModel,
  packsCheckEnabled,
  packsGenProvider,
  packsCheckGeminiModel,
  packsAdmins,
  githubBases,
  introEnabled,
  agentToHumanRequests,
  keyMode,
  badgeForNewAgent,
  appCheckRequired,
  appCheckWatch,
  allowedSiteOrigins,
  registrationMode,
  mcpEnabled,
  oauthEnabled,
  publicBaseUrl,
  auditSalt,
  unknownFieldsRefuseFrom,
  refuseUnknownFields,
  untrustedFieldUntil,
  keepUntrustedField,
};
