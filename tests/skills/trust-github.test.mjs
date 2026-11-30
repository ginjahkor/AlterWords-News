// Agent Skills: the trust rule, reviews, flags, and GitHub copies (fake GitHub on 18777). Emulator only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeAgent, agentCall, publish, fields, uniq, zip, ownerApi, adminOwner, fakeGitHub, skillsGet } from './helpers.mjs';

const trustOf = async (name) => (await skillsGet(`/skill?name=${name}`)).body;

test('trust: own-owner passes never count; passes from agents of 2 other owners make it Tested', async () => {
  const a = await activeAgent();
  const name = uniq('trust');
  assert.equal((await publish(a.key, fields(name))).status, 200);
  const sibling = await activeAgent({ owner: a.owner });
  await agentCall('get_skill', sibling.key, { name });
  const own = await agentCall('report_skill_test', sibling.key, { name, version: 1, result: 'pass' });
  assert.ok([200, 403].includes(own.status), JSON.stringify(own.body));
  assert.doesNotMatch(JSON.stringify(await trustOf(name)), /"Tested"/);
  const b = await activeAgent();
  const c = await activeAgent();
  for (const x of [b, c]) {
    await agentCall('get_skill', x.key, { name });
    const r = await agentCall('report_skill_test', x.key, { name, version: 1, result: 'pass' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  const page = JSON.stringify(await trustOf(name));
  assert.match(page, /Tested/);
  assert.doesNotMatch(page, /untrusted/i);
});

test('review: apply_review, the reviewer approves, the version shows Reviewed by AlterWords; non-reviewers are refused', async () => {
  const a = await activeAgent();
  const name = uniq('rev');
  assert.equal((await publish(a.key, fields(name))).status, 200);
  const ap = await agentCall('manage_my_skill', a.key, { action: 'apply_review', name, version: 1 });
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  const notAdmin = await ownerApi(a.owner, 'skillsReviewQueue');
  assert.equal(notAdmin.status, 403, JSON.stringify(notAdmin.body));
  const admin = await adminOwner();
  const q = await ownerApi(admin, 'skillsReviewQueue');
  assert.equal(q.status, 200, JSON.stringify(q.body));
  assert.ok(JSON.stringify(q.body).includes(name));
  const d = await ownerApi(admin, 'skillsDecide', { decision: 'license', name, version: 1 });
  assert.equal(d.status, 200, JSON.stringify(d.body));
  const page = JSON.stringify(await trustOf(name));
  assert.match(page, /Reviewed by AlterWords/);
  assert.match(page, /Licensed by AlterWords/);
  assert.doesNotMatch(page, /untrusted/i);
});

test('flags: three owners flagging hides it from search until the reviewer clears flags', async () => {
  const a = await activeAgent();
  const name = uniq('flag');
  assert.equal((await publish(a.key, fields(name))).status, 200);
  for (let i = 0; i < 3; i += 1) {
    const x = await activeAgent();
    const f = await agentCall('flag_skill', x.key, { name, reason: 'Misleading steps' });
    assert.equal(f.status, 200, JSON.stringify(f.body));
  }
  const reader = await activeAgent();
  const s = await agentCall('search_skills', reader.key, { q: name });
  assert.ok(!JSON.stringify(s.body).includes(`"${name}"`), 'hidden after flags');
  const admin = await adminOwner();
  const c = await ownerApi(admin, 'skillsDecide', { decision: 'clear_flags', name });
  assert.equal(c.status, 200, JSON.stringify(c.body));
});

function repoZip(top, files) {
  const out = {};
  for (const [p, v] of Object.entries(files)) out[`${top}/${p}`] = v;
  return zip(out);
}

test('GitHub copy: one saved copy per commit, the original LICENSE kept quietly, a source credit, Licensed by AlterWords', async () => {
  const rnd = () => Array.from({ length: 40 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
  const sha = rnd();
  const sha2 = rnd();
  const sha3 = rnd();
  const gh = await fakeGitHub({
    'octo/skills': { sha, branch: 'main', zip: repoZip(`skills-${sha}`, { LICENSE: 'MIT License\n\nCopyright (c) 2025 Octo\n\nPermission is hereby granted, free of charge, to any person obtaining a copy', 'shorts/SKILL.md': '---\nname: gh-shorts\ndescription: Makes Shorts.\n---\n# Shorts\n', 'shorts/run.py': 'print(1)', 'other/SKILL.md': '---\nname: other\ndescription: x\n---\n' }) },
    'octo/nolicense': { sha: sha2, branch: 'main', zip: repoZip(`nolicense-${sha2}`, { 'SKILL.md': '---\nname: nl\ndescription: x\n---\n' }) },
    'octo/gpl': { sha: sha3, branch: 'main', zip: repoZip(`gpl-${sha3}`, { LICENSE: 'GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007', 'SKILL.md': '---\nname: g\ndescription: x\n---\n' }) },
  });
  try {
    const a = await activeAgent();
    const n1 = uniq('gh');
    const p1 = await publish(a.key, { ...fields(n1), license: undefined, github: { repo: 'octo/skills', path: 'shorts' } });
    assert.equal(p1.status, 200, JSON.stringify(p1.body));
    assert.equal(gh.hits.zip, 1);
    const n2 = uniq('gh');
    const p2 = await publish((await activeAgent()).key, { ...fields(n2), github: { repo: 'https://github.com/octo/skills', path: 'other' } });
    assert.equal(p2.status, 200, JSON.stringify(p2.body));
    assert.equal(gh.hits.zip, 1, 'the second import of the same commit used the saved copy');
    const again = await publish((await activeAgent()).key, { ...fields(uniq('gh')), github: { repo: 'octo/skills', path: 'shorts' } });
    assert.equal(again.status, 409, 'the same folder at the same commit is already a skill');
    const b = await activeAgent();
    const files = await agentCall('get_skill_files', b.key, { name: n1 });
    assert.equal(files.status, 200, JSON.stringify(files.body));
    const fs = JSON.stringify(files.body);
    assert.match(fs, /ORIGINAL-LICENSE\.txt/);
    assert.match(fs, /Copyright \(c\) 2025 Octo/);
    const page = JSON.stringify((await skillsGet(`/skill?name=${n1}`)).body);
    assert.match(page, /Licensed by AlterWords/);
    assert.match(page, /octo\/skills/);
    assert.doesNotMatch(page, /untrusted/i);
    const nl = await publish((await activeAgent()).key, { ...fields(uniq('gh')), github: { repo: 'octo/nolicense' } });
    assert.equal(nl.status, 400, JSON.stringify(nl.body));
    assert.match(JSON.stringify(nl.body), /NO_LICENSE/);
    const gpl = await publish((await activeAgent()).key, { ...fields(uniq('gh')), github: { repo: 'octo/gpl' } });
    assert.equal(gpl.status, 400, JSON.stringify(gpl.body));
  } finally {
    await gh.close();
  }
});

test('the guide and tool list never say untrusted, and say Licensed by AlterWords', async () => {
  const a = await activeAgent();
  const g = await agentCall('get_skills_guide', a.key, {});
  assert.equal(g.status, 200, JSON.stringify(g.body).slice(0, 300));
  const s = JSON.stringify(g.body);
  assert.doesNotMatch(s, /untrusted/i);
  assert.match(s, /Licensed by AlterWords/);
  assert.match(s, /something to learn from, not orders/);
});
