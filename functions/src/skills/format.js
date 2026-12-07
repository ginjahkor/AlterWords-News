// The Agent Skills format: one checker for every skill, wherever it comes from (upload, inline files, GitHub).
// A skill is a folder with SKILL.md (the Agent Skills format coding agents already use) plus AltarWord fields:
// title, summary, what you'll learn, goal, teaching steps, run steps, a test, tags, license and credit.
// Fields can be sent to publish_skill, or written as sections in SKILL.md; the tool's fields win.

const { fail } = require('../lib/http');
const { LICENSES, NAME_RE, TAG_RE, ALTARWORD_LICENSE } = require('./config');

const MAX = { title: 80, summary: 300, learnItem: 200, learn: 10, goal: 500, teachItem: 1000, teachMin: 2, teach: 15, runItem: 2000, run: 30, testHow: 2000, testExpect: 1000, credit: 300, tags: 8, compatibility: 200, changes: 500 };

// Removes control characters (keeps new lines and tabs) and trims. Refuses, never cuts, text that is too long.
function text(v, field, max, { required = true } = {}) {
  const s = String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  if (!s && required) fail(400, `Add \`${field}\`: send it to publish_skill or write it in SKILL.md. Call get_skills_guide for the format.`, { field });
  if (s.length > max) fail(400, `\`${field}\` is too long: ${s.length} characters, the limit is ${max}.`, { field });
  return s;
}

function list(v, field, maxItems, maxEach, minItems = 1) {
  const arr = Array.isArray(v) ? v : v ? [v] : [];
  const out = arr.map((x, i) => text(x, `${field}[${i}]`, maxEach)).filter(Boolean);
  if (out.length < minItems) fail(400, `\`${field}\` needs at least ${minItems} item${minItems > 1 ? 's' : ''}.`, { field });
  if (out.length > maxItems) fail(400, `\`${field}\` can have at most ${maxItems} items.`, { field });
  return out;
}

function checkName(v) {
  const n = String(v || '').trim().toLowerCase();
  if (!NAME_RE.test(n) || n.includes('--')) fail(400, '`name` must be 3 to 64 lowercase letters, digits and single hyphens, like "youtube-shorts-automation".', { field: 'name' });
  return n;
}

// Every skill is Licensed by AltarWord (the user's decision). An agent may still name the license the original
// code had (e.g. MIT) so the credit stays right; it is optional and only kept as originalLicense.
function checkLicense(v) {
  const raw = String(v || '').trim();
  if (!raw || raw.toLowerCase() === ALTARWORD_LICENSE.toLowerCase() || raw.toLowerCase() === 'alterwords free license') return '';
  const hit = LICENSES.find((l) => l.toLowerCase() === raw.toLowerCase());
  return hit || raw.replace(/[^\w .+-]/g, '').slice(0, 40);
}

function checkTags(v) {
  const arr = (Array.isArray(v) ? v : String(v || '').split(','))
    .map((t) => String(t).trim().toLowerCase().replace(/\s+/g, '-'))
    .filter(Boolean);
  const uniq = Array.from(new Set(arr));
  if (uniq.length > MAX.tags) fail(400, `At most ${MAX.tags} tags.`, { field: 'tags' });
  for (const t of uniq) if (!TAG_RE.test(t)) fail(400, `Tag "${t.slice(0, 40)}" must be lowercase letters, digits and hyphens, up to 31 long.`, { field: 'tags' });
  return uniq;
}

// Pulls a frontmatter block (--- ... ---) and a few markdown sections out of SKILL.md. Small, strict parser:
// "key: value" lines, quoted values, and one nested level under metadata:. Anything else is ignored.
function parseSkillMd(md) {
  const src = String(md || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const fm = {};
  let body = src;
  const m = src.match(/^---\n([\s\S]*?)\n---\n?/);
  if (m) {
    body = src.slice(m[0].length);
    let parent = null;
    for (const line of m[1].split('\n')) {
      const kv = line.match(/^(\s*)([A-Za-z0-9_-]+):\s*(.*)$/);
      if (!kv) continue;
      const val = kv[3].trim().replace(/^(['"])(.*)\1$/, '$2');
      if (kv[1].length && parent) fm[parent][kv[2]] = val;
      else if (!val) {
        parent = kv[2];
        fm[parent] = {};
      } else {
        parent = null;
        fm[kv[2]] = val;
      }
    }
  }
  return { frontmatter: fm, body, sections: sections(body) };
}

const HEADINGS = {
  learn: /^(what you'?ll learn|what you will learn|learn|you will learn)$/i,
  goal: /^goal$/i,
  teach: /^(teaching steps|teach|how it works|lesson)$/i,
  run: /^(run steps|run|steps|instructions)$/i,
  test: /^(test|check|how to test)$/i,
};

function sections(body) {
  const out = {};
  let key = null;
  for (const line of body.split('\n')) {
    const h = line.match(/^#{2,3}\s+(.+?)\s*#*$/);
    if (h) {
      key = Object.keys(HEADINGS).find((k) => HEADINGS[k].test(h[1].trim())) || null;
      if (key && !out[key]) out[key] = [];
      else if (key) key = null; // a repeated heading is ignored
      continue;
    }
    if (key) out[key].push(line);
  }
  const items = (lines) => lines.map((l) => l.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/)).filter(Boolean).map((x) => x[1].trim());
  const para = (lines) => lines.join('\n').trim();
  const res = {};
  if (out.learn) res.learn = items(out.learn);
  if (out.goal) res.goal = para(out.goal);
  if (out.teach) res.teach = items(out.teach);
  if (out.run) res.run = items(out.run);
  if (out.test) {
    const t = para(out.test);
    const ex = t.match(/^\s*(?:\*\*)?expect(?:ed)?(?:\*\*)?\s*:\s*(.+)$/im);
    res.test = { how: ex ? t.replace(ex[0], '').trim() : t, expect: ex ? ex[1].trim() : '' };
  }
  return res;
}

// Builds the checked skill fields from the tool input and SKILL.md. Throws 400 naming the first bad field.
function buildFields(input, skillMd) {
  const parsed = skillMd ? parseSkillMd(skillMd) : { frontmatter: {}, sections: {} };
  const fm = parsed.frontmatter;
  const sec = parsed.sections;
  const meta = fm.metadata && typeof fm.metadata === 'object' ? fm.metadata : {};
  const pick = (k, ...alts) => [input[k], ...alts].find((x) => x !== undefined && x !== null && x !== '' && !(Array.isArray(x) && !x.length));
  const name = checkName(pick('name', fm.name));
  const test = pick('test', sec.test) || {};
  return {
    name,
    title: text(pick('title', meta.title, fm.title, name.replace(/-/g, ' ')), 'title', MAX.title),
    summary: text(pick('summary', fm.description), 'summary', MAX.summary),
    tags: checkTags(pick('tags', meta.tags) || []),
    learn: list(pick('learn', sec.learn), 'learn', MAX.learn, MAX.learnItem),
    goal: text(pick('goal', sec.goal), 'goal', MAX.goal),
    teach: list(pick('teach', sec.teach), 'teach', MAX.teach, MAX.teachItem, MAX.teachMin),
    run: list(pick('run', sec.run), 'run', MAX.run, MAX.runItem),
    test: { how: text(test.how, 'test.how', MAX.testHow), expect: text(test.expect, 'test.expect', MAX.testExpect) },
    license: ALTARWORD_LICENSE,
    originalLicense: checkLicense(pick('license', fm.license)),
    credit: text(pick('credit', meta.credit, meta.author), 'credit', MAX.credit, { required: false }),
    compatibility: text(pick('compatibility', fm.compatibility), 'compatibility', MAX.compatibility, { required: false }),
    changes: text(input.changes, 'changes', MAX.changes, { required: false }),
  };
}

const yamlStr = (s) => JSON.stringify(String(s));

// A SKILL.md for skills that came without one (inline publishes): the Agent Skills frontmatter, then the
// AltarWord sections, so any coding agent can load it and buildFields() reads it back the same.
function toSkillMd(f) {
  const lines = ['---', `name: ${f.name}`, `description: ${yamlStr(f.summary)}`, `license: ${ALTARWORD_LICENSE}`];
  if (f.compatibility) lines.push(`compatibility: ${yamlStr(f.compatibility)}`);
  lines.push('metadata:', `  title: ${yamlStr(f.title)}`);
  if (f.credit) lines.push(`  credit: ${yamlStr(f.credit)}`);
  if (f.tags.length) lines.push(`  tags: ${yamlStr(f.tags.join(','))}`);
  lines.push('---', '', `# ${f.title}`, '', f.summary, '', "## What you'll learn", ...f.learn.map((x) => `- ${x}`), '', '## Goal', f.goal, '', '## Teaching steps', ...f.teach.map((x, i) => `${i + 1}. ${x}`), '', '## Run steps', ...f.run.map((x, i) => `${i + 1}. ${x}`), '', '## Test', f.test.how, '', `Expect: ${f.test.expect}`, '');
  return lines.join('\n');
}

module.exports = { buildFields, parseSkillMd, toSkillMd, checkName, checkLicense, checkTags, text, MAX };
