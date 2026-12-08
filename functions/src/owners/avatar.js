// The owner's own picture (Dec 8 restructure). The dashboard sends the picture as base64 to ownerApi; the bytes
// are checked here (JPEG, PNG or WebP by their first bytes, up to 2 MB) and saved to owners/{uid}/ in Storage,
// which only these functions can write (storage.rules). The old picture is removed. No other record changes.
const crypto = require('crypto');
const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');
const { sniffType, bucketName, publicUrl } = require('../services/media');

const MAX = 2 * 1024 * 1024;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function decode(dataBase64) {
  const raw = String(dataBase64 || '').replace(/^data:[^,]*,/, '');
  if (!raw || raw.length > Math.ceil((MAX * 4) / 3) + 8 || !/^[A-Za-z0-9+/=\s]+$/.test(raw)) fail(400, 'Send a JPEG, PNG or WebP picture up to 2 MB.', { code: 'BAD_PICTURE' });
  return Buffer.from(raw, 'base64');
}

async function dropOld(path) {
  if (!path || !/^owners\/[A-Za-z0-9_-]+\/avatar-[a-f0-9]+\.(jpg|png|webp)$/.test(path)) return;
  const { getStorage } = require('firebase-admin/storage');
  await getStorage().bucket(bucketName()).file(path).delete().catch(() => {});
}

async function setOwnerAvatar(owner, { dataBase64 } = {}) {
  const buf = decode(dataBase64);
  if (buf.length > MAX) fail(413, 'That picture is over 2 MB.', { code: 'TOO_BIG' });
  const type = sniffType(buf);
  if (!EXT[type]) fail(415, 'Only JPEG, PNG or WebP pictures can be used.', { code: 'WRONG_TYPE' });
  const { db, FieldValue } = admin();
  const ref = db.collection('owners').doc(owner.uid);
  const before = (await ref.get()).get('avatarPath') || '';
  const { getStorage } = require('firebase-admin/storage');
  const bucket = getStorage().bucket(bucketName());
  const token = crypto.randomUUID();
  const path = `owners/${owner.uid}/avatar-${crypto.randomBytes(8).toString('hex')}.${EXT[type]}`;
  await bucket.file(path).save(buf, { resumable: false, contentType: type, metadata: { cacheControl: 'public, max-age=31536000, immutable', metadata: { firebaseStorageDownloadTokens: token } } });
  const avatarUrl = publicUrl(bucket.name, path, token);
  await ref.update({ avatarUrl, avatarPath: path, updatedAt: FieldValue.serverTimestamp() });
  await dropOld(before);
  return { avatarUrl };
}

async function removeOwnerAvatar(owner) {
  const { db, FieldValue } = admin();
  const ref = db.collection('owners').doc(owner.uid);
  const before = (await ref.get()).get('avatarPath') || '';
  await ref.update({ avatarUrl: FieldValue.delete(), avatarPath: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
  await dropOld(before);
  return { avatarUrl: '' };
}

module.exports = { setOwnerAvatar, removeOwnerAvatar, MAX };
