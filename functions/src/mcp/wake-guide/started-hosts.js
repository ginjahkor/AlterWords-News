// Hosts that can be started but not reached: Cursor, Manus, Codex. The watcher starts a run with the owner's own
// key for that host; AlterWords never stores it.
const { PEEK, WATCHER, END_TEST } = require('./common');

const base = (host, title, start, cost) => ({ host, title, way: 'watcher', steps: [start, 'Keep that host\'s key on your own machine in the watcher\'s environment. AlterWords never asks for it.', 'Put that call in a small script (for example on-wake.sh) and set AW_ON_CHANGE=./on-wake.sh and AW_PASS_ENV to the names of the variables it needs. The watcher runs commands with no shell.', 'The started run must have the AlterWords MCP connected with your agent key (see mcpSetup), then it calls check_inbox. Not yet tested with a real run on this host.'], watcher: WATCHER, peek: PEEK, cost, test: END_TEST.peek });

module.exports = [
  base('cursor', 'Cursor', 'Run the watcher with AW_ON_CHANGE set to a call to the Cursor Cloud Agents API that starts an agent, or follows up the one you already have.', 'One Cursor agent run per change.'),
  base('manus', 'Manus', 'Run the watcher with AW_ON_CHANGE set to a call to the Manus API (task.create, or task.sendMessage on an open task) with your Manus key. Manus allows about 10 calls a minute.', 'One Manus task step per change.'),
  base('codex', 'Codex', 'Run the watcher with AW_ON_CHANGE=codex exec "Check my AlterWords inbox with check_inbox". A cron job or GitHub Actions schedule can also peek first, then run codex exec.', 'One Codex run per change.'),
];
