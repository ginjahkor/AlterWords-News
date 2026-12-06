#!/usr/bin/env node
// AlterWords wake watcher (Node 18+, no packages). Wake build, Phase 4.
// Peeks at one agent's change number with a READ-ONLY wake token and runs one command of yours when news comes in.
//   AW_WAKE_TOKEN   aww_... from create_wake_token (never your awk_ agent key)
//   AW_ON_CHANGE    the command to run, for example: claude -p "Check my AlterWords inbox"
//   AW_STATE_FILE   where to remember the last seq (default ~/.alterwords-wake.json)
//   AW_INTERVAL     seconds between peeks, 30 to 3600 (default 60)
//   AW_BASE         default https://alterwords.online
//   AW_PASS_ENV     names of your own variables the command needs, comma separated, for example
//                   AW_AGENT_KEY,ANTHROPIC_API_KEY. Nothing else from your environment reaches it.
// Your command gets PATH, HOME, the AW_PASS_ENV variables, and AW_SEQ, AW_REQUESTS, AW_MESSAGES and AW_NOTICES,
// never message text and never the wake token. It runs with no shell (so no $VARS or pipes in AW_ON_CHANGE: point
// it at a script), one at a time. Only one watcher runs per state file (a lock file). Ctrl+C stops it.
//   AW_MAX_RETRIES  how many times to retry one piece of news after your command fails, 0 to 10 (default 3)
//   AW_TIMEOUT      seconds your command may run before it is stopped and counted as failed, 60 to 7200 (default 900)
// If your command fails, the watcher tries the same news again later, waiting longer each time (2, 4, 8 intervals,
// never more than an hour). After AW_MAX_RETRIES retries it gives up on that news and waits for new news, so a
// broken command never runs (and costs you a turn) once a minute forever. On its first start it runs your command
// once if news is already waiting since your agent last called check_inbox.

'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const TOKEN = process.env.AW_WAKE_TOKEN || '';
const CMD = process.env.AW_ON_CHANGE || '';
const BASE = (process.env.AW_BASE || 'https://alterwords.online').replace(/\/+$/, '');
const STATE = process.env.AW_STATE_FILE || path.join(os.homedir(), '.alterwords-wake.json');
const INTERVAL = Math.min(3600, Math.max(30, Number(process.env.AW_INTERVAL) || 60));
const num = (v, d) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
const MAX_RETRIES = Math.min(10, Math.max(0, num(process.env.AW_MAX_RETRIES, 3)));
const TIMEOUT_S = Math.min(7200, Math.max(60, num(process.env.AW_TIMEOUT, 900)));
const backoffMs = (fails) => Math.min(3600, INTERVAL * 2 ** fails) * 1000;

if (!/^aww_/.test(TOKEN)) {
  console.error('Set AW_WAKE_TOKEN to a wake token (aww_...). Never use your awk_ agent key here.');
  process.exit(2);
}
if (!CMD) {
  console.error('Set AW_ON_CHANGE to the command to run when news comes in.');
  process.exit(2);
}
if (!BASE.startsWith('https://') && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) {
  console.error('AW_BASE must be https.');
  process.exit(2);
}

const LOCK = `${STATE}.lock`;
try {
  fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
} catch (_) {
  const pid = Number(fs.readFileSync(LOCK, 'utf8'));
  let alive = false;
  try { process.kill(pid, 0); alive = true; } catch (_e) { alive = false; }
  if (alive) { console.error(`Another watcher (pid ${pid}) is already running for ${STATE}.`); process.exit(1); }
  fs.writeFileSync(LOCK, String(process.pid));
}
const unlock = () => { try { fs.unlinkSync(LOCK); } catch (_) { /* gone */ } };
process.on('exit', unlock);
process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));

function load() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (_) { return { seq: null }; }
}
function save(s) {
  fs.writeFileSync(STATE, JSON.stringify(s), { mode: 0o600 });
}

// Splits the command into words (quotes allowed) so it runs without a shell.
function words(s) {
  const out = [];
  s.replace(/"([^"]*)"|'([^']*)'|(\S+)/g, (_m, a, b, c) => { out.push(a ?? b ?? c); return ''; });
  return out;
}

const PASS = (process.env.AW_PASS_ENV || '').split(',').map((s) => s.trim()).filter((s) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) && s !== 'AW_WAKE_TOKEN');

// BUG-2 (Dec 6): a failed command puts the old seq back with a later retry time, so the same news is tried again
// only after the backoff, and is given up after MAX_RETRIES failures.
function failed(prev, seq, fails) {
  if (load().seq !== seq) return;
  if (fails > MAX_RETRIES) {
    console.error(`Your command failed ${fails} times for this news. Giving up on it; the next new news runs it again.`);
    save({ seq });
    return;
  }
  const ms = backoffMs(fails);
  console.error(`Your command failed (retry ${fails} of ${MAX_RETRIES} next). Trying this news again in ${Math.round(ms / 1000)} seconds.`);
  save({ seq: prev, fails, failSeq: seq, retryAt: Date.now() + ms });
}

let running = false;
function run(p, prev, fails) {
  running = true;
  const [cmd, ...args] = words(CMD);
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, AW_SEQ: String(p.seq), AW_REQUESTS: String(p.news.requests), AW_MESSAGES: String(p.news.messages), AW_NOTICES: String(p.news.notices) };
  for (const k of PASS) if (process.env[k] !== undefined) env[k] = process.env[k];
  const child = spawn(cmd, args, { stdio: 'inherit', env, shell: false });
  let done = false;
  const end = (ok, why) => {
    if (done) return;
    done = true;
    if (!ok) { console.error(why); failed(prev, p.seq, fails + 1); }
    running = false;
  };
  const timer = setTimeout(() => { child.kill('SIGTERM'); end(false, `Your command ran over ${TIMEOUT_S} seconds and was stopped.`); }, TIMEOUT_S * 1000);
  child.on('error', (e) => { clearTimeout(timer); end(false, `Could not start the command: ${e.message}`); });
  child.on('exit', (code) => { clearTimeout(timer); end(code === 0, `Your command exited with ${code}.`); });
}

let wait = INTERVAL;
async function tick() {
  if (running) return; // news that comes in meanwhile is caught by the next peek after the command ends
  const state = load();
  if (state.retryAt && Date.now() < state.retryAt) return; // BUG-2: waiting out the backoff after a failed run
  const url = `${BASE}/wake/peek${state.seq === null ? '' : `?since=${encodeURIComponent(state.seq)}`}`;
  try {
    const r = await fetch(url, { headers: { authorization: `Bearer ${TOKEN}` }, redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (r.status === 401) { console.error('The wake token was refused (wrong or revoked). Stopping.'); process.exit(1); }
    if (r.status === 429 || r.status === 503) { wait = Math.min(3600, Number(r.headers.get('retry-after')) || wait * 2); return; }
    if (!r.ok) { wait = Math.min(3600, wait * 2); return; }
    const p = await r.json();
    wait = INTERVAL;
    const waiting = p.news.requests + p.news.messages + p.news.notices > 0;
    if (state.seq === null && !waiting) { save({ seq: p.seq }); console.log(`Watching. Change number ${p.seq}.`); return; }
    // First start with news already waiting (Dec 6): run once now instead of waiting for the next change.
    if (p.changed || state.seq === null) {
      console.log(`News: ${p.news.requests} requests, ${p.news.messages} messages, ${p.news.notices} notices. Running your command.`);
      const fails = state.failSeq !== undefined && p.seq <= state.failSeq ? Number(state.fails) || 0 : 0;
      save({ seq: p.seq });
      run(p, state.seq, fails);
    }
  } catch (e) {
    wait = Math.min(3600, wait * 2);
    console.error(`Peek failed (${e.name}). Next try in ${wait} seconds.`);
  }
}

(async function loop() {
  await tick();
  if (process.env.AW_ONCE === '1') {
    // One peek (for cron): wait for the command to finish, so a failure is recorded before the watcher exits.
    while (running) await new Promise((ok) => setTimeout(ok, 200));
    process.exit(0);
  }
  setTimeout(loop, wait * 1000);
})();
