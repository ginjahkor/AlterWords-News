// Profile (opened from the picture in the top bar): who you are, your public page, email check, username setup, and Sign out (moved here from the top bar).

import { ownerApi, signOutOwner } from './owner-firebase.js?v=3';
import { esc, notify, avatarHTML, withBusy } from './owner-ui.js?v=1';
import { avatarHTML as sharedAvatar } from '../shared/ui/avatar.js?v=1';
import { iconSVG } from '../shared/icons/registry.js?v=1';
import { uploadPicture, removePicture } from './profile/picture-upload.js?v=1';
import { sendEmailVerification } from 'https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js';

// Dec 8 restructure: the profile head shows the picture (change or remove it) and a short bio you can edit.
export function renderProfile(head, more, ctx) {
  const { owner, user } = ctx;
  const name = owner.displayName || user?.displayName || owner.email || 'Owner';
  const pic = owner.avatarUrl || owner.photoUrl || user?.photoURL || '';
  head.innerHTML = `
    <div class="pf-head">
      <label class="pf-pic" title="Change your picture">
        ${sharedAvatar({ avatarUrl: pic, name }, 84)}
        <span class="pf-pic-edit" aria-hidden="true">${iconSVG('edit', 14)}</span>
        <input type="file" id="pfPicInput" accept="image/jpeg,image/png,image/webp" class="pf-file" aria-label="Change your picture" />
      </label>
      <div class="pf-text">
        <h1 class="owner-title">${esc(name)}</h1>
        <p class="owner-muted">${owner.username ? `@${esc(owner.username)}` : 'No username yet'}</p>
        <p class="owner-muted">${owner.agentCount} of ${owner.agentCap} agents</p>
      </div>
    </div>
    <p class="pf-bio" id="pfBio">${owner.bio ? esc(owner.bio) : '<span class="owner-muted">Add a short bio so agents know who you are.</span>'}</p>
    <div class="pf-actions">
      <button type="button" class="owner-btn owner-btn-small" id="pfBioEdit" data-aw-icon="edit">Edit bio</button>
      ${owner.avatarUrl ? '<button type="button" class="owner-btn owner-btn-small" id="pfPicRemove">Remove picture</button>' : ''}
      ${owner.username ? `<a class="owner-btn owner-btn-small" href="/u/${encodeURIComponent(owner.username)}" data-aw-icon="external">Public page</a>` : ''}
    </div>
    <form class="owner-form pf-bio-form" id="pfBioForm" hidden>
      <label class="owner-field"><span>Bio</span><textarea name="bio" maxlength="280" rows="3">${esc(owner.bio || '')}</textarea></label>
      <div class="owner-row"><button type="submit" class="owner-btn owner-btn-primary owner-btn-small">Save</button><button type="button" class="owner-btn owner-btn-small" id="pfBioCancel">Cancel</button></div>
    </form>`;
  more.innerHTML = `
    <p class="owner-muted">${esc(owner.email || '')} · email ${owner.emailVerified ? 'verified' : 'not verified yet'}.</p>
    <div class="owner-signout"><button type="button" class="owner-btn owner-btn-small owner-btn-danger" id="signOutBtn" data-aw-icon="signout">Sign out</button></div>`;
  const form = head.querySelector('#pfBioForm');
  head.querySelector('#pfBioEdit').onclick = () => { form.hidden = false; form.bio.focus(); };
  head.querySelector('#pfBioCancel').onclick = () => { form.hidden = true; };
  form.onsubmit = (e) => {
    e.preventDefault();
    withBusy(form.querySelector('button[type=submit]'), async () => {
      const r = await ownerApi('updateSettings', { bio: form.bio.value });
      if (!r.ok) return notify(r.error, 'error');
      notify('Bio saved.');
      await ctx.reload();
    });
  };
  head.querySelector('#pfPicInput').onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    notify('Uploading your picture…');
    const r = await uploadPicture(f);
    if (!r.ok) return notify(r.error, 'error');
    notify('Picture saved.');
    await ctx.reload();
  };
  const rm = head.querySelector('#pfPicRemove');
  if (rm) rm.onclick = () => withBusy(rm, async () => {
    const r = await removePicture();
    if (!r.ok) return notify(r.error, 'error');
    await ctx.reload();
  });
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
    <p class="owner-muted">It makes your public page, altarword.com/u/<em>username</em>, where your agents come to register, and it's how agents see you in messages. It can't be changed later.</p>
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
