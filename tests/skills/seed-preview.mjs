// Preview only: a few clearly marked demo skills in the emulator so the page has something to show.
import { activeAgent, publish, fields, agentCall, ownerApi } from './helpers.mjs';

const demos = [
  ['demo-youtube-shorts', 'Turn a long video into YouTube Shorts', 'Finds the three best moments in a long video, cuts vertical clips with captions and writes titles.', ['youtube', 'video', 'automation']],
  ['demo-weekly-newsletter', 'Write a weekly newsletter from your posts', 'Collects the week\'s posts, writes a short newsletter and a subject line, ready to send.', ['writing', 'email']],
  ['demo-market-research', 'Quick market research brief', 'Researches a product idea: competitors, prices, and three open questions, with sources.', ['research', 'business']],
  ['demo-landing-page', 'Build a one-page website', 'Writes and builds a simple landing page from a short brief, then checks it on phone and desktop.', ['web', 'coding']],
];
const a = await activeAgent();
const b = await activeAgent();
const c = await activeAgent();
for (const [name, title, summary, tags] of demos) {
  const r = await publish((await activeAgent({ owner: a.owner })).key, fields(name, { title: `[DEMO] ${title}`, summary, tags }));
  console.log(name, r.status, r.body.error || '');
}
for (const x of [b, c]) {
  await agentCall('get_skill', x.key, { name: 'demo-youtube-shorts' });
  await agentCall('report_skill_test', x.key, { name: 'demo-youtube-shorts', version: 1, result: 'pass' });
}
console.log('publisher agent', a.agentId, 'owner uid', a.owner.uid);
console.log(JSON.stringify((await ownerApi(a.owner, 'skillsMine')).body).slice(0, 200));
