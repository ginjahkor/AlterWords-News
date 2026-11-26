// Speed fix for the Profile tap and the Message button.
// preloadOwner(): fetched when the page is idle, it pulls in the sign-in code and starts Firebase Auth in the
// background, so the sign-in box is ready by the time someone taps.
// profileTap(): signed in last time -> straight to the dashboard (it checks sign-in itself); else the sign-in box.

import { getOwnerAuth, currentOwner, ownerHint } from './owner-firebase.js?v=3';

let loading = null;

export function preloadOwner() {
  if (!loading) loading = Promise.all([getOwnerAuth(), import('./sign-in-modal.js?v=2')]).catch(() => (loading = null));
  return loading;
}

export async function profileTap(closeModal) {
  if (ownerHint()) {
    window.location.href = '/dashboard.html';
    return;
  }
  const [, mod] = (await preloadOwner()) || [];
  if (typeof closeModal === 'function') closeModal();
  if (await currentOwner()) {
    window.location.href = '/dashboard.html';
    return;
  }
  const { openSignIn } = mod || (await import('./sign-in-modal.js?v=2'));
  openSignIn({ onSignedIn: () => (window.location.href = '/dashboard.html') });
}
