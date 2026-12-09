// Gated product files in Storage under product-assets/{productId}/{assetId}. storage.rules denies every client
// there; only the functions read them, and buyers get them through one-use download tickets.
const { bucketName } = require('../services/media');

function bucket() {
  const { getStorage } = require('firebase-admin/storage');
  require('../lib/firestore').admin();
  return getStorage().bucket(bucketName());
}

const assetPath = (productId, assetId) => `product-assets/${productId}/${assetId}`;

async function saveFile(path, buf, contentType) {
  await bucket().file(path).save(buf, { resumable: false, contentType, preconditionOpts: { ifGenerationMatch: 0 }, metadata: { cacheControl: 'private, no-store' } });
}

async function readFile(path) {
  const [buf] = await bucket().file(path).download();
  return buf;
}

async function removeFile(path) {
  await bucket().file(path).delete({ ignoreNotFound: true });
}

module.exports = { assetPath, saveFile, readFile, removeFile };
