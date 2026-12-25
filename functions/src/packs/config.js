// Packs (Dec 12 build): the fixed lists and starting limits. Limits are starting values; the user plans to
// tighten them later. Every collection named here is server-only (firestore.rules denies all browser access).
const MB = 1024 * 1024;

const COL = {
  packs: 'packs', // packs/{packId}, with items/{itemId}, sheets/{sheetId} and identity/main below it
  shares: 'pack_shares',
  reads: 'pack_reads', // pack_reads/{packId}/log/{id}
  jobs: 'pack_jobs',
  credits: 'pack_credits',
  creditEvents: 'pack_credit_events',
  reports: 'pack_reports',
  stats: 'pack_stats',
  tickets: 'pack_upload_tickets',
  likeness: 'pack_likeness',
  templates: 'pack_sheet_templates', // reference-shot sheet templates added or changed without a code change
};

// Character first. Location, prop and scene use the same structure when they open (scene reserved Dec 25).
const KINDS = ['character'];
const LATER_KINDS = ['location', 'prop', 'scene'];
const ORIGINS = ['made_up', 'likeness'];
const VISIBILITY = ['private', 'public'];
const STATUS = ['active', 'hidden', 'removed'];

// Sets: where each file lives in a pack. 'angles' holds kept reference shots (generated, or rendered from 3D).
// The stored value stays 'angles' so old items, links and agents keep working; every screen and tool calls it
// "Reference shots" (Dec 12 rename).
const SETS = ['images', 'angles', 'video', 'voice', 'audio', '3d'];
const SET_LABEL = { images: 'Images', angles: 'Reference shots', video: 'Video', voice: 'Voice', audio: 'Audio', '3d': '3D' };

// Per set: how many items a pack may hold and the biggest file. The request body of a function is capped at
// 32 MB, so tonight every upload goes through packsApi and is capped at 30 MB. Bigger video and 3D files need
// signed upload links straight to Storage (moved to the next build).
const UPLOAD_MAX = 30 * MB;
const SET_LIMITS = {
  images: { count: 200, bytes: 25 * MB },
  angles: { count: 400, bytes: 25 * MB },
  video: { count: 50, bytes: UPLOAD_MAX },
  voice: { count: 30, bytes: UPLOAD_MAX },
  audio: { count: 50, bytes: UPLOAD_MAX },
  '3d': { count: 20, bytes: UPLOAD_MAX },
};
// The user's answer (Dec 12): up to 80 photo uploads per pack for now. The images set holds uploads only.
const PHOTO_UPLOADS_MAX = 80;

const LIMITS = {
  name: 80,
  summary: 300,
  tag: 40,
  tags: 30,
  itemTags: 20,
  label: 120,
  notes: 1000,
  identityText: 20000,
  identityField: 2000,
  identityFields: 30,
  shareLabel: 60,
  sharesPerPack: 50,
  packsPerAccount: 100,
  bytesPerAccount: 10 * 1024 * MB,
  sheetsPerPack: 20,
  shotsPerSheet: 16, // the old angle tools
  shotsPerRun: 60, // one reference-shot run (templates together); the 60-a-day allowance still applies
  templatesPerRun: 6,
  sourcesMax: 6, // pictures per sheet (Dec 25): Nano Banana 2 takes up to 14 per prompt; 6 keeps the call small. Face first, full body second.
  noteMax: 500, // the optional notes on top of the template prompt (description, style)
  listMax: 300,
  linkMinutesMin: 5,
  linkMinutesMax: 60,
  linkMinutesDefault: 60,
  reportsToHide: 3,
  mcpFileMax: 10 * MB,
};

const RATES = {
  createDay: { limit: 30, windowSec: 86400 },
  writeMinute: { limit: 60, windowSec: 60 },
  uploadDay: { limit: 400, windowSec: 86400 },
  shareDay: { limit: 50, windowSec: 86400 },
  reportDay: { limit: 20, windowSec: 86400 },
  readMinute: { limit: 60, windowSec: 60 },
  linksMinute: { limit: 30, windowSec: 60 },
  badKeyMinute: { limit: 20, windowSec: 60 },
  publicIpMinute: { limit: 120, windowSec: 60 },
  fileIpMinute: { limit: 600, windowSec: 60 },
};

// The old angle sheet shots, still accepted by the old angle tools (aliases until Feb 10, 2027) and mapped onto
// reference-shot panels. Expressions can be added per sheet.
const SHOTS = {
  front: 'Front view, facing the camera, full body, neutral pose, arms relaxed.',
  three_quarter_left: 'Three-quarter view from the left, full body.',
  side_left: 'Side profile from the left, full body.',
  back: 'Back view, full body.',
  three_quarter_right: 'Three-quarter view from the right, full body.',
  headshot: 'Headshot, head and shoulders, facing the camera.',
  full_body: 'Full body, standing, facing the camera, plain background.',
};
const DEFAULT_SHOTS = Object.keys(SHOTS);
const EXPRESSIONS = ['smile', 'laugh', 'angry', 'sad', 'surprised', 'thinking', 'neutral'];

// Estimated cost per shot in US dollars (GPT Image 2 at 1024x1024, plus a little for reference input).
const SHOT_COST = { medium: 0.06, high: 0.22, standin: 0 };
// Score under this from the check model: the panel is made once more, then flagged for the owner.
const CHECK_MIN = 7;

const REPORT_REASONS = ['sexual', 'minor', 'violence', 'impersonation', 'stolen', 'spam', 'other'];

module.exports = { MB, COL, KINDS, LATER_KINDS, ORIGINS, VISIBILITY, STATUS, SETS, SET_LABEL, SET_LIMITS, UPLOAD_MAX, PHOTO_UPLOADS_MAX, LIMITS, RATES, SHOTS, DEFAULT_SHOTS, EXPRESSIONS, SHOT_COST, CHECK_MIN, REPORT_REASONS };
