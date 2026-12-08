// Picks a picture, shrinks it on the phone to at most 512px (JPEG), and sends it to ownerApi. The server
// checks the type and size again (owners/avatar.js); this only keeps uploads small and quick.
import { ownerApi } from '../owner-firebase.js?v=3';

const SIDE = 512;

function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture we can read.')); };
    img.src = url;
  });
}

export async function uploadPicture(file) {
  if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) return { ok: false, error: 'Pick a JPEG, PNG or WebP picture.' };
  if (file.size > 15 * 1024 * 1024) return { ok: false, error: 'That picture is too large.' };
  let data;
  try { data = await shrink(file); } catch (e) { return { ok: false, error: e.message }; }
  return ownerApi('setOwnerAvatar', { dataBase64: data });
}

export const removePicture = () => ownerApi('removeOwnerAvatar');
