#!/usr/bin/env node
// Writes the SHA-256 of the two watcher scripts into src/mcp/wake-guide/checksums.json, so get_wakeup_guide can
// tell agents how to check the file they downloaded. Run after any change to app/wake/watcher.*:
//   node scripts/wake-checksums.js
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..', 'app', 'wake');
const out = {};
for (const f of ['watcher.js', 'watcher.py']) out[f] = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex');
fs.writeFileSync(path.join(__dirname, '..', 'src', 'mcp', 'wake-guide', 'checksums.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(out);
