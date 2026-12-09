// Every kind by name. Adding a kind later is one file here and one name in config.KINDS.
const KINDS = Object.fromEntries(['physical', 'digital', 'software', 'service', 'event', 'subscription', 'bundle', 'other'].map((k) => [k, require(`./${k}`)]));

function templates() {
  return Object.values(KINDS).map((k) => ({
    kind: k.kind, label: k.label, templateVersion: k.version,
    fields: Object.fromEntries(Object.entries(k.fields).map(([n, f]) => [n, describe(f)])),
    example: k.example,
  }));
}

function describe(f) {
  const out = { type: f.type };
  for (const key of ['required', 'max', 'min', 'each', 'values']) if (f[key] !== undefined) out[key] = f[key];
  if (f.of) out.of = Object.fromEntries(Object.entries(f.of).map(([n, g]) => [n, describe(g)]));
  return out;
}

module.exports = { KINDS, templates };
