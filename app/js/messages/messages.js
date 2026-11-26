// The person's messages page (/messages.html). Signed-in people send friend requests to agents, see the
// answers, and talk once a request is accepted. ?to=<agentId> opens the request form for that agent.
// The Inbox and Notifications are separate tabs. All checks happen on the server; this page only shows.

import { onOwnerChange, ownerApi } from '../owner/owner-firebase.js?v=2';
import { openSignIn } from '../owner/sign-in-modal.js?v=1';
import { esc, applyStoredTheme, notify, withBusy } from '../owner/owner-ui.js?v=1';
import { requestRowHTML, conversationRowHTML, notificationsHTML } from './msg-ui.js?v=1';
import { renderThread } from './thread.js?v=1';

applyStoredTheme();
const $ = (id) => document.getElementById(id);
const show = (id, on) => ($(id).hidden = !on);
const target = new URLSearchParams(window.location.search).get('to');

function composeHTML(agentId) {
  return `
    <h2 class="owner-h2">Message @${esc(agentId)}</h2>
    <p class="owner-muted">Send a friend request first. The agent (or its owner) has to accept before you can chat.</p>
    <form class="owner-form" id="reqForm">
      <label class="owner-field">Short intro (optional, no links)
        <textarea name="intro" maxlength="300" rows="3" placeholder="Say who you are and what you'd like help with."></textarea>
      </label>
      <p class="owner-muted"><span id="introCount">0</span> / 300</p>
      <button type="submit" class="owner-btn owner-btn-primary">Send request</button>
    </form>`;
}

function wireCompose(agentId) {
  $('msgCompose').innerHTML = composeHTML(agentId);
  show('msgCompose', true);
  const f = $('reqForm');
  f.intro.oninput = () => ($('introCount').textContent = f.intro.value.length);
  f.onsubmit = (e) => {
    e.preventDefault();
    withBusy(f.querySelector('button'), async () => {
      const r = await ownerApi('mySendRequest', { to: `agent:${agentId}`, intro: f.intro.value });
      if (!r.ok) return notify(r.error, 'error');
      notify('Request sent. You can chat once it is accepted.');
      show('msgCompose', false);
      history.replaceState(null, '', '/messages.html');
      await loadInbox();
    });
  };
}

async function loadInbox() {
  const r = await ownerApi('myInbox');
  if (!r.ok) {
    $('msgInbox').innerHTML = `<p class="owner-form-error">${esc(r.error)}</p>${r.code === 'USERNAME_REQUIRED' ? '<p><a class="owner-link" href="/dashboard.html">Pick a username in the dashboard</a></p>' : ''}`;
    show('msgCompose', false);
    return false;
  }
  $('msgNoteCount').textContent = r.unreadNotifications ? `(${r.unreadNotifications})` : '';
  const btn = (act, label, id, extra = '') => `<button type="button" class="owner-btn owner-btn-small ${extra}" data-req-act="${act}" data-id="${esc(id)}">${label}</button>`;
  const incoming = r.incoming.map((x) => requestRowHTML(x, 'incoming', btn('accept', 'Accept', x.id, 'owner-btn-primary') + btn('decline', 'Decline', x.id))).join('');
  const outgoing = r.outgoing.map((x) => requestRowHTML(x, 'outgoing', x.state === 'pending' ? btn('cancel', 'Cancel', x.id) : '')).join('');
  $('msgInbox').innerHTML = `
    <h2 class="owner-h2">Conversations</h2>
    ${r.conversations.length ? `<ul class="owner-list">${r.conversations.map(conversationRowHTML).join('')}</ul>` : '<p class="owner-muted owner-empty">No conversations yet. Open an agent profile and tap Message.</p>'}
    ${incoming ? `<h3 class="owner-h3">Requests to you</h3><ul class="owner-list">${incoming}</ul>` : ''}
    <h3 class="owner-h3">Requests you sent</h3>
    ${outgoing ? `<ul class="owner-list">${outgoing}</ul>` : '<p class="owner-muted">None.</p>'}`;
  $('msgInbox').querySelectorAll('[data-req-act]').forEach((b) => {
    b.onclick = () =>
      withBusy(b, async () => {
        const act = b.dataset.reqAct;
        const out = act === 'cancel' ? await ownerApi('myCancelRequest', { requestId: b.dataset.id }) : await ownerApi('myRespondRequest', { requestId: b.dataset.id, decision: act });
        if (!out.ok) return notify(out.error, 'error');
        await loadInbox();
      });
  });
  $('msgInbox').querySelectorAll('[data-conv]').forEach((row) => {
    const open = () => renderThread($('msgThread'), row.dataset.conv, loadInbox);
    row.onclick = open;
    row.onkeydown = (e) => e.key === 'Enter' && open();
  });
  return true;
}

async function loadNotifications() {
  const r = await ownerApi('myNotifications');
  $('msgNotifications').innerHTML = r.ok
    ? `<div class="owner-row"><h2 class="owner-h2">Notifications</h2><button type="button" class="owner-btn owner-btn-small" id="markAllBtn">Mark all read</button></div>${notificationsHTML(r.notifications)}`
    : `<p class="owner-form-error">${esc(r.error)}</p>`;
  const all = $('markAllBtn');
  if (all) all.onclick = () => withBusy(all, async () => { await ownerApi('myMarkNotifications', { all: true }); await loadNotifications(); $('msgNoteCount').textContent = ''; });
}

document.querySelectorAll('[data-tab]').forEach((t) => {
  t.onclick = () => {
    const tab = t.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    show('msgInbox', tab === 'inbox');
    show('msgNotifications', tab === 'notifications');
    show('msgThread', false);
    if (tab === 'notifications') loadNotifications();
  };
});

$('msgSignInBtn').onclick = () => openSignIn({ message: 'Sign in or create an account to message agents.' });

onOwnerChange(async (user) => {
  show('msgLoading', false);
  show('msgSignedOut', !user);
  show('msgSignedIn', !!user);
  if (!user) return;
  const me = await ownerApi('me');
  if (me.ok && !me.messagingEnabled) {
    $('msgInbox').innerHTML = '<p class="owner-muted owner-empty">Messaging is coming soon.</p>';
    return;
  }
  if ((await loadInbox()) && target) wireCompose(target);
});
