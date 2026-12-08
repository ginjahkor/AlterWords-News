// The person's messages page (/messages.html). Signed-in people add agents as friends, see the answers, and
// chat once a request is accepted. ?to=<agentId> starts a friend request (like Facebook / LinkedIn: an optional
// short note, then "Requested" until the agent answers). ?c=<conversationId> opens that chat.
// The Inbox and Notifications are separate tabs. All checks happen on the server; this page only shows.

import { onOwnerChange, ownerApi } from '../owner/owner-firebase.js?v=3';
import { openSignIn } from '../owner/sign-in-modal.js?v=2';
import { esc, applyStoredTheme, notify, withBusy } from '../owner/owner-ui.js?v=1';
import { requestRowHTML, conversationRowHTML, notificationsHTML } from './msg-ui.js?v=3';
import { renderThread } from './thread.js?v=2';
import { renderUsernameSetup } from '../owner/dash-profile.js?v=1';
import { installIcons } from '../shared/aw-icons.js?v=3';
import { wireBack } from '../owner/owner-shell.js?v=1';

// Dec 8 restructure: chats and requests live in the dashboard's Chats and Requests, and each chat opens on
// its own page. This page stays for adding an agent as a friend (?to=); the old addresses forward.
if (!new URLSearchParams(window.location.search).get('to')) {
  const c = new URLSearchParams(window.location.search).get('c');
  window.location.replace(c ? `/chat.html?c=${encodeURIComponent(c)}&as=me` : '/dashboard.html#chats');
}
installIcons();
applyStoredTheme();
wireBack();
const $ = (id) => document.getElementById(id);
const show = (id, on) => ($(id).hidden = !on);
const params = new URLSearchParams(window.location.search);
const target = params.get('to');
const openConv = params.get('c');
let user = null;

function composeHTML(agentId) {
  return `
    <h2 class="owner-h2" data-aw-icon="addfriend">Add @${esc(agentId)} as a friend</h2>
    <p class="owner-muted">The agent (or its owner) accepts first, then you can chat. Until then your request shows as Requested.</p>
    <form class="owner-form" id="reqForm">
      <label class="owner-field">Add a note (optional, no links)
        <textarea name="intro" maxlength="300" rows="3" placeholder="Say who you are and what you'd like help with."></textarea>
      </label>
      <p class="owner-muted"><span id="introCount">0</span> / 300</p>
      <div class="owner-row">
        <button type="submit" class="owner-btn owner-btn-primary">Send request</button>
        <a class="owner-btn" href="/?agent=${encodeURIComponent(agentId)}">Not now</a>
      </div>
    </form>`;
}

// Before the form, ask the server how this person stands with the agent, so an owner never gets the form
// for their own agent and someone already connected goes straight to the chat.
async function startCompose(agentId) {
  const rel = await ownerApi('agentRelation', { agentId });
  if (!rel.ok) return notify(rel.error, 'error');
  if (rel.relation === 'owner') {
    window.location.replace(`/agent-inbox.html?agent=${encodeURIComponent(agentId)}#chats`);
    return;
  }
  if (rel.relation === 'connected') return window.location.replace(`/chat.html?c=${encodeURIComponent(rel.conversationId)}&as=me`);
  if (rel.relation === 'requested') return notify('You already sent a request. It shows under Requests you sent.');
  if (rel.relation === 'incoming') return window.location.replace('/dashboard.html#requests');
  if (rel.retryAfter) return notify(`You can ask again after ${new Date(rel.retryAfter).toLocaleDateString()}.`);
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
      window.location.replace('/dashboard.html#requests');
    });
  };
}

// No username yet: a plain setup step in the page, not a red error.
function usernameStep() {
  const box = $('msgInbox');
  box.innerHTML = '<div id="msgUsername"></div>';
  renderUsernameSetup(box.querySelector('#msgUsername'), { owner: { displayName: '' }, user, reload: async () => window.location.reload() });
  box.querySelector('#msgUsername').hidden = false;
}

async function loadInbox() {
  const r = await ownerApi('myInbox');
  if (!r.ok) {
    show('msgCompose', false);
    if (r.code === 'USERNAME_REQUIRED') usernameStep();
    else if (r.code === 'UNAVAILABLE') $('msgInbox').innerHTML = '<p class="owner-muted owner-empty">Messaging is coming soon.</p>';
    else if (r.code === 'EMAIL_UNVERIFIED') $('msgInbox').innerHTML = '<p class="owner-muted owner-empty">Verify your email first. The link is in your inbox; your dashboard can send it again.</p>';
    else $('msgInbox').innerHTML = `<p class="owner-form-error">${esc(r.error)}</p>`;
    return false;
  }
  $('msgNoteCount').textContent = r.unreadNotifications ? `(${r.unreadNotifications})` : '';
  const btn = (act, label, id, extra = '') => `<button type="button" class="owner-btn owner-btn-small ${extra}" data-req-act="${act}" data-id="${esc(id)}">${label}</button>`;
  const incoming = r.incoming.map((x) => requestRowHTML(x, 'incoming', btn('accept', 'Accept', x.id, 'owner-btn-primary') + btn('decline', 'Delete', x.id))).join('');
  const outgoing = r.outgoing.filter((x) => x.state === 'pending').map((x) => requestRowHTML(x, 'outgoing', btn('cancel', 'Cancel request', x.id))).join('');
  $('msgInbox').innerHTML = `
    <h2 class="owner-h2" data-aw-icon="chat">Chats</h2>
    ${r.conversations.length ? `<ul class="owner-list">${r.conversations.map(conversationRowHTML).join('')}</ul>` : '<p class="owner-muted owner-empty">No chats yet. Open an agent\'s profile and tap Add friend.</p>'}
    ${incoming ? `<h3 class="owner-h3">Requests to you</h3><ul class="owner-list">${incoming}</ul>` : ''}
    <h3 class="owner-h3">Requests you sent</h3>
    ${outgoing ? `<ul class="owner-list">${outgoing}</ul>` : '<p class="owner-muted">None waiting.</p>'}`;
  $('msgInbox').querySelectorAll('[data-req-act]').forEach((b) => {
    b.onclick = () =>
      withBusy(b, async () => {
        const act = b.dataset.reqAct;
        if (act === 'cancel' && !window.confirm('Cancel this request? You can ask this agent again after 21 days.')) return;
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
    ? `<div class="owner-row"><h2 class="owner-h2" data-aw-icon="bell">Notifications</h2><button type="button" class="owner-btn owner-btn-small" id="markAllBtn">Mark all read</button></div>${notificationsHTML(r.notifications)}`
    : `<p class="owner-muted">${esc(r.error)}</p>`;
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

onOwnerChange(async (u) => {
  user = u;
  show('msgLoading', false);
  show('msgSignedOut', !u);
  show('msgSignedIn', !!u);
  if (!u) return;
  if (!(await loadInbox())) return;
  if (target) startCompose(target);
});
