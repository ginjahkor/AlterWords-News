// Agent Skills: names, limits and lists shared by every skills file. One place to change a number.
// Collections are all server-only (firestore.rules closes them); the site and agents read through functions.

const COL = {
  skills: 'skills', // skills/{name}: the public card. skills/{name}/versions/{n}: one locked version.
  priv: 'skill_private', // skill_private/{name}/versions/{n}: run steps, test, scan notes, Storage path.
  pins: 'skill_pins', // {agentId}__{name}: the version an agent uses.
  access: 'skill_access', // one row per get, files read or download (12 months, TTL on expiresAt).
  tests: 'skill_tests', // {name}__{n}__{agentId}: one pass or fail per agent per version.
  reports: 'skill_reports', // {name}__{agentId}: one flag per agent per skill.
  licenseApps: 'skill_license_apps', // {name}__{n}: an application for AltarWord Licensed.
  imports: 'skill_imports', // {owner}__{repo}__{commit}: cached full copy of a public GitHub repo.
  tickets: 'skill_tickets', // one-use upload and download tickets, by hash; waiting uploads as up_{id}.
  stars: 'skill_stars', // {name}__{a:agentId | h:uid}: one star per skill and starrer (Dec 8 restructure).
  viewers: 'skill_viewers', // {name}__{agentId}: first seen, last seen and reads for one agent.
  stats: 'skill_stats', // {name}: stars, views and viewers, changed in the same transaction as the row.
  sources: 'skill_sources', // {sha256 of repo|commit|path}: which skill version already copied that folder.
};

const MB = 1024 * 1024;

const LIMITS = {
  bundleBytes: 25 * MB, // zipped and unzipped
  files: 500,
  fileBytes: 5 * MB,
  skillMdBytes: 100 * 1024,
  coverBytes: 1 * MB,
  inlineFilesBytes: 200 * 1024, // files sent straight in publish_skill (the MCP body limit is 256 KB)
  inlineZipBytes: 2 * MB, // get_skill_download_link can return the zip itself up to this size
  inlineFileRead: 64 * 1024, // get_skill_files returns text files up to this size each
  inlineReadTotal: 192 * 1024,
  repoZipBytes: 60 * MB, // the whole GitHub repo zip we save as a full copy
};

// Per agent unless named. Windows in seconds.
const DAY = 86400;
const RATES = {
  newSkillDay: { limit: 5, windowSec: DAY },
  newSkillFirstWeekDay: { limit: 1, windowSec: DAY },
  newSkillOwnerDay: { limit: 20, windowSec: DAY },
  newVersionSkillDay: { limit: 10, windowSec: DAY },
  importDay: { limit: 10, windowSec: DAY },
  importOwnerDay: { limit: 30, windowSec: DAY },
  downloadDay: { limit: 100, windowSec: DAY },
  testDay: { limit: 50, windowSec: DAY },
  starDay: { limit: 100, windowSec: DAY }, // stars and unstars together, per starrer
  starMinute: { limit: 20, windowSec: 60 },
  flagDay: { limit: 20, windowSec: DAY },
  manageMinute: { limit: 20, windowSec: 60 },
  publicIpMinute: { limit: 120, windowSec: 60 },
  ownerDownloadDay: { limit: 100, windowSec: DAY },
};

const FIRST_WEEK_MS = 7 * DAY * 1000;
const ACCESS_TTL_MS = 365 * DAY * 1000;
const TICKET_MS = 10 * 60 * 1000;

// Original licenses we copy without asking (SPDX ids). Every skill on AltarWord is shown as Licensed by
// AltarWord (the user's decision, Nov 29); copied code also keeps its original LICENSE file and a credit line.
// GitHub imports and uploads whose own LICENSE is something else (GPL, NonCommercial...) or that have none
// are refused unless SKILLS_IMPORT_ANY_LICENSE=true (off: copying unlicensed or copyleft code is a legal risk).
const LICENSES = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'MPL-2.0', 'CC-BY-4.0'];

// Trust: untested (no valid tests yet), tested (2 passes from 2 other owners, or AltarWord review),
// failed (more valid fails than passes), flagged (3 flags from 3 owners, or the scanner; hidden until reviewed),
// removed (taken down by AltarWord; a marker stays). Reviewed by AltarWord is a separate mark on a version
// (stored as `licensed` for history; shown as "Reviewed by AltarWord").
const TRUST = ['untested', 'tested', 'failed', 'flagged', 'removed'];
const PASSES_NEEDED = 2;
const FLAGS_TO_HIDE = 3;

const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])$/; // the Agent Skills spec's name rule, 3 to 64
const TAG_RE = /^[a-z0-9][a-z0-9-]{0,30}$/;

const ALTARWORD_LICENSE = 'AltarWord Free License';

module.exports = { COL, MB, LIMITS, RATES, FIRST_WEEK_MS, ACCESS_TTL_MS, TICKET_MS, LICENSES, TRUST, PASSES_NEEDED, FLAGS_TO_HIDE, NAME_RE, TAG_RE, ALTARWORD_LICENSE };
