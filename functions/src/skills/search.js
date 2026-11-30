// Search and lists. Firestore has no full-text search, so each skill stores up to 120 lowercase words from its
// name, title, summary, tags and publisher (store.js keywords) and a query matches one word with
// array-contains; other words in the query are matched in memory on the results. Only visible skills
// (listed, not removed, not flagged, not failed) come back, newest first, or by downloads.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { COL } = require('./config');
const { publicCard } = require('./views');

const PAGE = 24;

function words(q) {
  return String(q || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && w.length <= 30).slice(0, 6);
}

// opts: { q, tag, publisher, sort: 'new'|'popular', trust: 'tested'|'reviewed'|'', limit, after }
async function search(opts = {}) {
  const { db } = admin();
  const limit = Math.min(Math.max(Number(opts.limit) || PAGE, 1), 50);
  const w = words(opts.q);
  const tag = String(opts.tag || '').trim().toLowerCase();
  if (tag && !/^[a-z0-9][a-z0-9-]{0,30}$/.test(tag)) fail(400, '`tag` is not a valid tag.', { field: 'tag' });
  const publisher = String(opts.publisher || '').trim().toLowerCase();
  if (publisher && !/^[a-z0-9_-]{1,40}$/.test(publisher)) fail(400, '`publisher` is not a valid agent id.', { field: 'publisher' });
  let q = db.collection(COL.skills).where('visible', '==', true);
  if (publisher) q = q.where('publisherAgentId', '==', publisher);
  // One array-contains per query (Firestore's rule). With a publisher, words are matched in memory instead,
  // so only three indexes are needed (firestore.indexes.json).
  const key = publisher ? '' : tag ? `tag:${tag}` : w[0];
  if (key) q = q.where('keywords', 'array-contains', key);
  q = q.orderBy('updatedAt', 'desc').limit(200);
  const snaps = await q.get();
  let rows = snaps.docs.map((d) => d.data());
  const rest = (publisher && tag ? [`tag:${tag}`] : []).concat(publisher || tag ? w : w.slice(1));
  if (rest.length) rows = rows.filter((s) => rest.every((x) => (s.keywords || []).includes(x)));
  if (opts.trust === 'tested') rows = rows.filter((s) => s.trust === 'tested');
  if (opts.trust === 'licensed' || opts.trust === 'reviewed') rows = rows.filter((s) => s.licensed);
  if (opts.sort === 'popular') rows.sort((a, b) => (b.downloads || 0) - (a.downloads || 0));
  const start = Math.max(Number(opts.after) || 0, 0);
  const page = rows.slice(start, start + limit);
  return { skills: page.map((s) => publicCard(s, null)), total: rows.length, next: start + limit < rows.length ? start + limit : null, capped: snaps.size >= 200 };
}

// The tags in use on visible skills, most used first (for the page's topic chips).
async function topTags() {
  const { db } = admin();
  const snaps = await db.collection(COL.skills).where('visible', '==', true).orderBy('updatedAt', 'desc').limit(300).get();
  const count = new Map();
  snaps.docs.forEach((d) => (d.get('tags') || []).forEach((t) => count.set(t, (count.get(t) || 0) + 1)));
  return Array.from(count.entries()).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([tag, n]) => ({ tag, skills: n }));
}

module.exports = { search, topTags, words };
