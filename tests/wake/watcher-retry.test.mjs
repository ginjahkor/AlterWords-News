// BUG-2 (Dec 6 review): a failing AW_ON_CHANGE command must not be rerun on every peek forever. Each failure waits
// longer (backoff) and after 3 retries (AW_MAX_RETRIES, so 4 runs) the watcher gives up on that news until new news comes in.
// Runs the real watcher.js and watcher.py, one peek per run (AW_ONCE=1), against a local stand-in peek server.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const APP = new URL('../../app/wake/', import.meta.url).pathname;
let seq = 5;
const server = http.createServer((req, res) => {
  const since = Number(new URL(req.url, 'http://x').searchParams.get('since'));
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ seq, changed: Number.isFinite(since) && since < seq, news: { requests: 0, messages: 1, notices: 0 } }));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const BASE = `http://127.0.0.1:${server.address().port}`;
after(() => {
  server.closeAllConnections();
  server.close();
});

// The server runs in this process, so the watcher runs async (a sync spawn would block the server).
async function peekOnce(runner, dir) {
  const env = { PATH: process.env.PATH, HOME: dir, AW_ONCE: '1', AW_BASE: BASE, AW_WAKE_TOKEN: 'aww_test', AW_INTERVAL: '60', AW_STATE_FILE: path.join(dir, 'state.json'), AW_ON_CHANGE: `sh -c "echo run >> ${dir}/runs; exit 1"` };
  await new Promise((ok) => {
    const c = spawn(runner[0], runner.slice(1), { env, stdio: 'ignore' });
    const t = setTimeout(() => c.kill(), 15000);
    c.on('exit', () => {
      clearTimeout(t);
      ok();
    });
  });
}
const runs = (dir) => (fs.existsSync(`${dir}/runs`) ? fs.readFileSync(`${dir}/runs`, 'utf8').trim().split('\n').length : 0);
const state = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
const timePasses = (dir) => fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ...state(dir), retryAt: 0 }));
const fresh = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aww-'));
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ seq: 4 }));
  return dir;
};

for (const [name, runner] of [
  ['watcher.js', ['node', `${APP}watcher.js`]],
  ['watcher.py', ['python3', `${APP}watcher.py`]],
]) {
  test(`${name}: on first start it runs once if news is already waiting`, async () => {
    seq = 5;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aww-'));
    await peekOnce(runner, dir);
    assert.equal(runs(dir), 1, 'news waiting at start ran the command');
  });

  test(`${name}: a failing command is not rerun on the very next peek`, async () => {
    seq = 5;
    const dir = fresh();
    for (let i = 0; i < 6; i += 1) await peekOnce(runner, dir);
    assert.equal(runs(dir), 1, `six peeks in a row ran the failing command ${runs(dir)} times`);
    const s = state(dir);
    assert.equal(s.fails, 1);
    assert.ok(s.retryAt - Date.now() > 100 * 1000, 'the first retry waits at least two intervals');
  });

  test(`${name}: after 3 retries it gives up on that news, and new news runs again`, async () => {
    seq = 5;
    const dir = fresh();
    let lastWait = 0;
    for (let i = 0; i < 8; i += 1) {
      await peekOnce(runner, dir);
      const s = state(dir);
      if (s.retryAt) {
        const w = s.retryAt - Date.now();
        assert.ok(w >= lastWait - 2000, 'each wait is at least as long as the one before');
        assert.ok(w <= 3600 * 1000 + 2000, 'no wait is longer than an hour');
        lastWait = w;
        timePasses(dir);
      }
    }
    assert.equal(runs(dir), 4, 'the cap is 4 runs (1 + 3 retries) for one piece of news');
    assert.equal(state(dir).seq, 5, 'the watcher moved past the news it gave up on');
    seq = 6;
    await peekOnce(runner, dir);
    assert.equal(runs(dir), 5, 'new news runs the command again');
  });
}
