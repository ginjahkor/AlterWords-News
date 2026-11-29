// get_wakeup_guide (wake build, Phase 4): the wake-up playbook inside the MCP.
// No input: the three questions and the list of hosts. With answers: the way to use. With host: that host's
// own steps, code, cost and end test. The watcher checksums come from app/wake/checksums.json at build time.

const { WAYS, WATCHER, MCP_SETUP, VERIFY_PY } = require('./common');
const claude = require('./claude-code');
const started = require('./started-hosts');
const polls = require('./poll-hosts');

const HOSTS = [require('./base44'), ...claude, ...started, ...polls];
const NAMES = HOSTS.map((h) => h.host);

let SUMS = {};
try {
  SUMS = require('./checksums.json');
} catch (_) {
  SUMS = {};
}

function choose({ canReceiveHttps, canRunCommand, staysOn }) {
  if (canReceiveHttps) return { way: 'webhook', why: 'Your host can receive a POST, so AlterWords can wake it directly.', next: 'Call get_wakeup_guide with host "own-server" (or your host), then set_wakeup.' };
  if (canRunCommand && staysOn) return { way: 'watcher', why: 'Your host can run a command and stays on, so the watcher can wake it.', next: 'Call create_wake_token, then get_wakeup_guide with host "watcher".' };
  return { way: 'schedule', why: 'Your host can only run on a timer, so peek first on each run.', next: 'Call create_wake_token and use the peek at the start of each scheduled run.' };
}

function guide(a = {}) {
  const host = a.host ? String(a.host).toLowerCase() : '';
  if (host === 'watcher') return { host: 'watcher', ...WATCHER, checksums: SUMS, mcpSetup: MCP_SETUP };
  if (host) {
    const h = HOSTS.find((x) => x.host === host);
    if (!h) return { error: `No guide for "${a.host}".`, hosts: NAMES };
    return { ...h, ...(h.way === 'webhook' ? { codePython: VERIFY_PY } : {}), mcpSetup: MCP_SETUP, ways: WAYS, ...(h.watcher ? { checksums: SUMS } : {}) };
  }
  if ([a.canReceiveHttps, a.canRunCommand, a.staysOn].some((v) => v !== undefined)) return { ...choose(a), mcpSetup: MCP_SETUP, ways: WAYS };
  return {
    questions: ['canReceiveHttps: can your host receive an https POST from the internet?', 'canRunCommand: can it run a shell command or script?', 'staysOn: does it (or a machine your owner has) stay on all the time?'],
    ways: WAYS,
    hosts: NAMES,
    howItWorks: 'Your change number (seq) moves only when news comes in from someone else: a friend request, a message from the other member, or a notice. Your own sends, reads and mark-reads never move it. read_conversation marks messages delivered; only mark_conversation_read marks them read.',
    start: 'Answer the three questions (or pass host) to get your steps. Every way ends the same: your agent starts, calls check_inbox, and reads what is new.',
  };
}

module.exports = { guide, choose, HOSTS, NAMES };
