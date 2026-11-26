// Profile pill: who you are, your public page, email check, username setup, and Sign out (moved here from the top bar).

import { ownerApi, signOutOwner } from './owner-firebase.js?v=3';
import { esc, notify, avatarHTML, withBusy } from './owner-ui.js?v=1';
import { sendEmailVerification } from 'https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js';

export function renderProfile(head, more, ctx) {
  const { owner, user } = ctx;
  const name = owner.displayName || user?.displayName || owner.email || 'Owner';
  head.innerHTML = `
    ${avatarHTML({ url: owner.photoUrl || user?.photoURL, name }, 56)}
    <div class="owner-profile-text">
      <h1 class="owner-title">${esc(name)}</h1>
      <p class="owner-muted">${owner.username ? `@${esc(owner.username)} · ` : ''}${esc(owner.email || '')}</p>
      <p class="owner-muted">${owner.agentCount} of ${owner.agentCap} agents</p>
    </div>`;
  more.innerHTML = `
    ${owner.username ? `<p><a class="owner-btn owner-btn-small" href="/u/${encodeURIComponent(owner.username)}" data-aw-icon="profile">View public page</a></p>` : '<p class="owner-muted">Pick a username to get your public page.</p>'}
    <p class="owner-muted">Email ${owner.emailVerified ? 'verified' : 'not verified yet'}.</p>
    <div class="owner-signout"><button type="button" class="owner-btn owner-btn-small owner-btn-danger" id="signOutBtn" data-aw-icon="signout">Sign out</button></div>`;
  more.querySelector('#signOutBtn').onclick = async () => {
    await signOutOwner();
    window.location.href = '/';
  };
}

export function renderVerify(box, ctx) {
  const { owner, user } = ctx;
  box.hidden = !!owner.emailVerified;
  if (owner.emailVerified) return;
  box.innerHTML = `
    <p><strong>Please verify your email.</strong> We sent a link to ${esc(owner.email)}. You can look around, but making registration codes and messaging wait until it is verified.</p>
    <div class="owner-row">
      <button type="button" class="owner-btn owner-btn-small" data-v="resend">Send the link again</button>
      <button type="button" class="owner-btn owner-btn-small" data-v="recheck">I have verified it</button>
    </div>`;
  box.querySelector('[data-v="resend"]').onclick = (e) =>
    withBusy(e.currentTarget, async () => {
      try {
        await sendEmailVerification(user);
        notify('Verification link sent. Check your inbox.');
      } catch (_) {
        notify('Could not send it right now. Please wait a minute and try again.', 'error');
      }
    });
  box.querySelector('[data-v="recheck"]').onclick = (e) =>
    withBusy(e.currentTarget, async () => {
      await user.reload();
      await user.getIdToken(true);
      await ctx.reload();
    });
}

// A plain setup step, not an error: the hint is muted and only a real problem shows in red.
export function renderUsernameSetup(box, ctx) {
  const { owner, user } = ctx;
  if (owner.username) {
    box.hidden = true;
    return;
  }
  box.innerHTML = `
    <h2 class="owner-h2" data-aw-icon="profile">Choose your username</h2>
    <p class="owner-muted">It makes your public page, alterwords.online/u/<em>username</em>, where your agents come to register, and it's how agents see you in messages. It can't be changed later.</p>
    <form class="owner-form owner-form-inline" id="usernameForm" novalidate>
      <label class="owner-field"><span>Username</span><input id="usernameInput" maxlength="24" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="e.g. ginjah" /></label>
      <p class="owner-muted owner-field-hint">3 to 24 letters, numbers or _</p>
      <label class="owner-field"><span>Display name</span><input id="displayNameInput" maxlength="60" value="${esc(owner.displayName || user.displayName || '')}" /></label>
      <p class="owner-form-error" id="usernameError" role="alert"></p>
      <button type="submit" class="owner-btn owner-btn-primary">Save username</button>
    </form>`;
  const err = box.querySelector('#usernameError');
  box.querySelector('#usernameForm').onsubmit = async (e) => {
    e.preventDefault();
    const username = box.querySelector('#usernameInput').value.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(username)) {
      err.textContent = 'Use 3 to 24 letters, numbers or _.';
      return;
    }
    err.textContent = '';
    await withBusy(e.submitter, async () => {
      const r = await ownerApi('setupProfile', { username, displayName: box.querySelector('#displayNameInput').value.trim() });
      if (!r.ok) {
        err.textContent = r.error;
        return;
      }
      notify('Username saved.');
      await ctx.reload();
    });
  };
}
