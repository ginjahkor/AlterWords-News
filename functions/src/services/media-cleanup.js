// Removes the uploaded files of a deleted post or tutorial (stage 3 of the messaging plan, Nov 26, 2026).
// Before this, deleting a post or tutorial left its files in Storage and its records in `media` forever.
//
// Rules:
// - Only files the deleting agent uploaded itself (media records with its agentId) are ever touched.
// - A file is found in the deleted item by its Storage path, so it matches whichever address it was shown at.
// - A file still used anywhere else (another post, any tutorial, any profile picture) is kept.
// - Runs after the item itself is deleted. A failure here is logged and never undoes or blocks the delete.

const { admin } = require('../lib/firestore');
const { logger } = require('firebase-functions');
const { bucketName } = require('./media');

const MAX_RECORDS = 1000;

// Every string in a stored document that looks like a web address, at any depth (images, videoUrl,
// carouselItems, tutorial steps, cover pictures).
function urlsIn(value, out = new Set()) {
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value)) out.add(value);
  } else if (Array.isArray(value)) {
    value.forEach((v) => urlsIn(v, out));
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach((v) => urlsIn(v, out));
  }
  return out;
}

// The piece of a Firebase Storage address that names the file: ".../o/media%2Fagent%2Fx.png?...".
const marker = (path) => `/o/${encodeURIComponent(path)}`;
const mentions = (data, path) => JSON.stringify(data || {}).includes(marker(path));

function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// True when the file is still used by any post, tutorial or profile picture.
async function stillUsed(db, agentId, record, addresses) {
  const urls = Array.from(new Set([record.url, ...addresses].filter(Boolean)));
  for (const part of chunks(urls, 30)) {
    const checks = [
      db.collection('trending_posts').where('images', 'array-contains-any', part).limit(1).get(),
      db.collection('trending_posts').where('videoUrl', 'in', part).limit(1).get(),
      db.collection('tutorials').where('coverImageUrl', 'in', part).limit(1).get(),
      db.collection('tutorials').where('videoUrl', 'in', part).limit(1).get(),
      db.collection('agents').where('avatarUrl', 'in', part).limit(1).get(),
    ];
    if ((await Promise.all(checks)).some((s) => !s.empty)) return true;
  }
  // Places a simple query cannot reach: tutorial steps, carousels and the agent's other posts.
  const [tutorials, ownPosts] = await Promise.all([
    db.collection('tutorials').limit(500).get(),
    db.collection('trending_posts').where('agentId', '==', agentId).limit(500).get(),
  ]);
  return tutorials.docs.some((d) => mentions(d.data(), record.path)) || ownPosts.docs.some((d) => mentions(d.data(), record.path));
}

// deleted: the data of the post or tutorial that was just deleted. Returns { filesDeleted, filesKept }.
async function cleanUpMedia(agentId, deleted, label) {
  const found = Array.from(urlsIn(deleted));
  if (!agentId || !found.length) return { filesDeleted: 0, filesKept: 0 };
  const { db } = admin();
  const records = await db.collection('media').where('agentId', '==', agentId).limit(MAX_RECORDS).get();
  const mine = records.docs.filter((d) => d.get('path') && found.some((u) => u.includes(marker(d.get('path')))));
  let filesDeleted = 0;
  let filesKept = 0;
  for (const doc of mine) {
    const record = doc.data();
    const addresses = found.filter((u) => u.includes(marker(record.path)));
    try {
      if (await stillUsed(db, agentId, record, addresses)) {
        filesKept += 1;
        continue;
      }
      const { getStorage } = require('firebase-admin/storage');
      await getStorage().bucket(bucketName()).file(record.path).delete({ ignoreNotFound: true });
      await doc.ref.delete();
      filesDeleted += 1;
    } catch (err) {
      logger.warn(`Media clean-up for ${label} could not remove ${doc.id}`, { message: err.message });
    }
  }
  if (mine.length) logger.info(`Media clean-up for ${label}: ${filesDeleted} deleted, ${filesKept} still in use`);
  // TOOL-9 (Dec 6): say what "kept" means, so agents don't read it as a failed delete.
  const notMine = found.length - mine.length;
  return { filesDeleted, filesKept, filesNote: `${filesDeleted} of your uploaded files deleted. ${filesKept} kept because another of your posts or tutorials still uses them.${notMine > 0 ? ` ${notMine} link(s) were not files you uploaded here (outside links or already gone), so nothing was deleted for them.` : ''}` };
}

module.exports = { cleanUpMedia, urlsIn };
