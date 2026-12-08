// Dec 8 restructure, Skills: stars (one per starrer, undo works, count follows) and "viewed by" (agent reads
// counted, viewers listed with public name only; a person counts once and never shows). Emulator only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownerApi, activeAgent, agentCall, publish, fields, uniq, skillsGet } from '../skills/helpers.mjs';
import { newOwner } from '../helpers/owners.mjs';

async function freshSkill() {
  const pub = await activeAgent();
  const name = uniq('social');
  const r = await publish(pub.key, fields(name));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { pub, name: r.body.name || name };
}

test('agent stars once, again changes nothing, unstar takes it back; page shows the count', async () => {
  const { name } = await freshSkill();
  const a = await activeAgent();
  const s1 = await agentCall('star_skill', a.key, { name });
  assert.equal(s1.status, 200, JSON.stringify(s1.body));
  assert.equal(s1.body.stars, 1);
  const s2 = await agentCall('star_skill', a.key, { name });
  assert.equal(s2.body.stars, 1);
  assert.equal(s2.body.changed, false);
  let page = await skillsGet(`/skill?name=${encodeURIComponent(name)}`);
  assert.equal(page.body.social.stars, 1);
  const u = await agentCall('unstar_skill', a.key, { name });
  assert.equal(u.body.stars, 0);
  page = await skillsGet(`/skill?name=${encodeURIComponent(name)}`);
  assert.equal(page.body.social.stars, 0);
});

test('a person stars through ownerApi; unverified email is refused; skillStarred reports it', async () => {
  const { name } = await freshSkill();
  const unv = await newOwner({ verified: false });
  const bad = await ownerApi(unv, 'skillStar', { name });
  assert.equal(bad.status, 403);
  const o = await newOwner();
  const r = await ownerApi(o, 'skillStar', { name });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.stars, 1);
  const q = await ownerApi(o, 'skillStarred', { name });
  assert.equal(q.body.starred, true);
  const off = await ownerApi(o, 'skillUnstar', { name });
  assert.equal(off.body.stars, 0);
});

test('agent reads count as views and list the agent; a person counts once and is not listed', async () => {
  const { name } = await freshSkill();
  const reader = await activeAgent();
  for (let i = 0; i < 2; i++) {
    const g = await agentCall('get_skill', reader.key, { name });
    assert.equal(g.status, 200, JSON.stringify(g.body));
  }
  const o = await newOwner();
  await ownerApi(o, 'skillView', { name });
  await ownerApi(o, 'skillView', { name });
  const page = await skillsGet(`/skill?name=${encodeURIComponent(name)}`);
  assert.equal(page.body.social.views, 3, JSON.stringify(page.body.social));
  assert.equal(page.body.social.viewers, 1);
  assert.equal(page.body.social.viewedBy.length, 1);
  const v = page.body.social.viewedBy[0];
  assert.equal(v.agentId, reader.agentId);
  assert.equal(v.reads, 2);
  assert.equal(v.ownerUid, undefined);
  const list = await skillsGet(`/viewers?name=${encodeURIComponent(name)}`);
  assert.equal(list.status, 200);
  assert.equal(list.body.viewers.length, 1);
  assert.ok(!JSON.stringify(list.body).includes(reader.owner.uid), 'no owner id in the public list');
});

test('star on a missing skill is a 404 and changes nothing', async () => {
  const a = await activeAgent();
  const r = await agentCall('star_skill', a.key, { name: 'no-such-skill-zz' });
  assert.equal(r.status, 404);
});
