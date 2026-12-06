// A small in-memory stand-in for Firestore, Cloud Tasks and the webhook POST, for wake unit tests that need exact
// control over timing (the resend race). No emulator. Transactions are optimistic like Firestore's: reads are
// versioned and a commit retries when a document it read changed meanwhile. Writes apply at commit.
// installFakes(fnRequire) must run BEFORE the module under test is required, because modules copy their imports.

const INC = Symbol('increment');
const NOW = Symbol('serverTimestamp');

export const ts = (ms) => ({ toMillis: () => ms, toDate: () => new Date(ms), _ms: ms });

function clone(v) {
  if (v === null || typeof v !== 'object') return v;
  if (v._ms !== undefined) return ts(v._ms);
  if (Array.isArray(v)) return v.map(clone);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]));
}

function setPath(obj, dotted, value) {
  const parts = dotted.split('.');
  let o = obj;
  for (const p of parts.slice(0, -1)) {
    if (!o[p] || typeof o[p] !== 'object') o[p] = {};
    o = o[p];
  }
  const last = parts[parts.length - 1];
  if (value && value[INC] !== undefined) o[last] = (Number(o[last]) || 0) + value[INC];
  else if (value === NOW) o[last] = ts(Date.now());
  else o[last] = clone(value);
}

const getPath = (obj, dotted) => dotted.split('.').reduce((o, p) => (o == null ? undefined : o[p]), obj);

export function makeStore() {
  const docs = new Map(); // path -> { data, v }
  const snapOf = (path, ref) => {
    const e = docs.get(path);
    const data = e ? clone(e.data) : undefined;
    return { exists: !!e, ref, id: path.split('/').pop(), data: () => clone(data), get: (f) => clone(getPath(data || {}, f)) };
  };
  const write = (path, fields) => {
    const e = docs.get(path);
    if (!e) throw Object.assign(new Error(`no document ${path}`), { code: 5 });
    for (const [k, v] of Object.entries(fields)) setPath(e.data, k, v);
    e.v += 1;
  };
  const ref = (path) => {
    const r = {
      path,
      get: async () => snapOf(path, r),
      update: async (f) => write(path, f),
      set: async (d) => docs.set(path, { data: clone(d), v: (docs.get(path)?.v || 0) + 1 }),
    };
    return r;
  };
  const db = {
    collection: (c) => ({ doc: (id) => ref(`${c}/${id}`) }),
    doc: (p) => ref(p),
    async runTransaction(fn) {
      for (let i = 0; i < 25; i += 1) {
        const reads = new Map();
        const writes = [];
        const tx = {
          get: async (r) => {
            reads.set(r.path, docs.get(r.path)?.v || 0);
            return snapOf(r.path, r);
          },
          update: (r, f) => writes.push([r.path, f]),
          set: (r, d) => writes.push([r.path, null, d]),
        };
        const out = await fn(tx);
        await new Promise((ok) => setImmediate(ok));
        if ([...reads].some(([p, v]) => (docs.get(p)?.v || 0) !== v)) continue; // contention: retry
        for (const [p, f, d] of writes) {
          if (d) docs.set(p, { data: clone(d), v: (docs.get(p)?.v || 0) + 1 });
          else write(p, f);
        }
        return out;
      }
      throw new Error('transaction contention');
    },
  };
  const seed = (path, data) => docs.set(path, { data: clone(data), v: 1 });
  const read = (path) => clone(docs.get(path)?.data);
  const fake = {
    db,
    Timestamp: { now: () => ts(Date.now()), fromMillis: ts },
    FieldValue: { increment: (n) => ({ [INC]: n }), serverTimestamp: () => NOW },
    auth: {},
  };
  return { fake, seed, read };
}

// Wires the fakes into the functions' module cache. Returns the controls the test drives.
export function installFakes(fnRequire) {
  process.env.WAKE_ENABLED = 'true';
  process.env.WEBHOOKS_ENABLED = 'true';
  process.env.WAKE_BUNDLE_SECONDS = '1';
  delete process.env.FUNCTIONS_EMULATOR;
  const store = makeStore();
  fnRequire('./src/lib/firestore').admin = () => store.fake;
  const tasks = [];
  const fnPath = fnRequire.resolve('firebase-admin/functions');
  fnRequire.cache[fnPath] = { id: fnPath, filename: fnPath, loaded: true, exports: { getFunctions: () => ({ taskQueue: () => ({ enqueue: async (data, opts) => tasks.push({ data, opts }) }) }) } };
  const posts = [];
  const net = { answer: async () => ({ ok: false, status: 500, ms: 1, error: 'HTTP 500' }) };
  fnRequire('./src/lib/safe-fetch').safePost = async (url, headers, body) => {
    const id = headers['webhook-id'];
    posts.push({ id, body: JSON.parse(body) });
    return net.answer(id);
  };
  fnRequire('./src/lib/seal').open = (sealed) => sealed;
  const notices = [];
  const store2 = fnRequire('./src/notifications/store');
  store2.notify = async (to, kind, opts) => {
    notices.push({ to, kind, opts });
    return `n${notices.length}`;
  };
  return { ...store, tasks, posts, net, notices };
}
