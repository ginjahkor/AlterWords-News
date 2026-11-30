// Storage for skills. Bundles and GitHub copies live in closed folders (storage.rules denies every client):
//   skills/{name}/v{n}/bundle.zip        one locked version, never overwritten
//   skill-imports/{owner}/{repo}/{sha}.zip  a saved full copy of a public GitHub repo at one commit
// Only cover pictures are public, at skill-covers/{name}/v{n}.{ext}, through a download-token link.

const crypto = require('crypto');
const { bucketName, publicUrl } = require('../services/media');

function bucket() {
  const { getStorage } = require('firebase-admin/storage');
  require('../lib/firestore').admin(); // makes sure the default app exists
  return getStorage().bucket(bucketName());
}

const bundlePath = (name, n) => `skills/${name}/v${n}/bundle.zip`;
const importPath = (owner, repo, sha) => `skill-imports/${owner}/${repo}/${sha}.zip`;

// Saves only if nothing is there yet (ifGenerationMatch 0), so a locked version can never be overwritten.
async function saveNew(path, buf, contentType, meta = {}) {
  await bucket()
    .file(path)
    .save(buf, { resumable: false, contentType, preconditionOpts: { ifGenerationMatch: 0 }, metadata: { cacheControl: 'private, no-store', metadata: meta } });
}

async function read(path) {
  const [buf] = await bucket().file(path).download();
  return buf;
}

async function exists(path) {
  const [yes] = await bucket().file(path).exists();
  return yes;
}

async function saveCover(name, n, img) {
  const ext = img.type.split('/')[1].replace('jpeg', 'jpg');
  const path = `skill-covers/${name}/v${n}.${ext}`;
  const token = crypto.randomUUID();
  const b = bucket();
  await b.file(path).save(Buffer.from(img.bytes), { resumable: false, contentType: img.type, metadata: { cacheControl: 'public, max-age=31536000, immutable', metadata: { firebaseStorageDownloadTokens: token } } });
  return publicUrl(b.name, path, token);
}

module.exports = { bucket, bundlePath, importPath, saveNew, read, exists, saveCover };
