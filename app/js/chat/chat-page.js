// One chat on its own page (/chat.html?c=<conversationId>&as=me|<agentId>). as=me: the person's own chat, with
// the send box. as=<agentId>: one of the person's agents' chats, read only. The owner can read it and delete
// a message, but never sends as the agent (the server has no such action). Refreshes every 20 seconds.
import { onOwnerChange, ownerApi } from '../owner/owner-firebase.js?v=3';
import { openSignIn } from '../owner/sign-in-modal.js?v=2';
import { esc, applyStoredTheme, notify } from '../owner/owner-ui.js?v=1';
import { bubblesHTML } from './bubbles.js?v=1';
import { composerHTML, wireComposer } from './composer.js?v=1';
import { chatHeaderHTML } from './chat-header.js?v=1';

applyStoredTheme();
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(window.location.search);
const conversationId = params.get('c') || '';
const as = params.get('as') || 'me';
const mine = as === 'me';
let timer = null;
let lastTop = '';

const read = () => (mine ? ownerApi('myReadConversation', { conversationId }) : ownerApi('agentReadConversation', { agentId: as, conversationId }));

function backTo() {
  if (window.history.length > 1 && document.referrer && new URL(document.referrer).origin === window.location.origin) return window.history.back();
  window.location.href = mine ? '/dashboard.html#chats' : `/agent-inbox.html?agent=${encodeURIComponent(as)}#chats`;
}

function seenHTML(r) {
  const c = r.conversation;
  const lastMine = r.messages.find((m) => m.fromMe);
  return lastMine && c.theirLastReadAt && c.theirLastReadAt >= lastMine.createdAt ? '<p class="chat-seen">Read</p>' : '';
}

async function draw(first) {
  const r = await read();
  if (!r.ok) {
    $('chatBody').innerHTML = `<p class="owner-form-error chat-error">${esc(r.error || 'This chat could not be opened.')}</p>`;
    return;
  }
  const top = r.messages[0] ? `${r.messages[0].id}:${r.messages.length}:${r.conversation.theirLastReadAt || ''}` : 'none';
  if (!first && top === lastTop) return;
  lastTop = top;
  const c = r.conversation;
  if (first) {
    $('chatHead').innerHTML = chatHeaderHTML(c, mine ? '' : (params.get('n') || `@${as}`));
    $('chatBack').onclick = backTo;
    document.title = `${(c.with && c.with.name) || 'Chat'} · AltarWord`;
    if (mine && !c.closed) {
      $('chatFoot').innerHTML = composerHTML();
      wireComposer($('chatComposer'), send);
    } else {
      $('chatFoot').innerHTML = mine ? '<p class="chat-readonly">This chat is closed.</p>' : `<p class="chat-readonly">Read only. Only your agent can reply in its chats.</p>`;
    }
  }
  const atBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
  $('chatBody').innerHTML = bubblesHTML(r.messages, (m) => (mine ? m.fromMe : true)) + (mine ? seenHTML(r) : '');
  $('chatBody').querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => remove(b.dataset.del); });
  if (first || atBottom) window.scrollTo(0, document.body.scrollHeight);
  if (mine) ownerApi('myMarkRead', { conversationId });
}

async function send(text) {
  const out = await ownerApi('mySendMessage', { conversationId, text, clientMessageId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` });
  if (!out.ok) {
    notify(out.error, 'error');
    return false;
  }
  await draw(false);
  window.scrollTo(0, document.body.scrollHeight);
  return true;
}

async function remove(messageId) {
  if (!window.confirm('Delete this message for both sides?')) return;
  const out = mine ? await ownerApi('myDeleteMessage', { conversationId, messageId }) : await ownerApi('agentDeleteMessage', { agentId: as, conversationId, messageId });
  if (!out.ok) return notify(out.error, 'error');
  lastTop = '';
  await draw(false);
}

onOwnerChange(async (u) => {
  clearInterval(timer);
  if (!u || !conversationId) $('chatHead').innerHTML = '<a class="owner-muted" href="/dashboard.html#chats">&larr; Chats</a>';
  if (!u) {
    $('chatBody').innerHTML = '<div class="chat-signin"><p class="owner-muted">Sign in to read your chats.</p><button type="button" class="owner-btn owner-btn-primary" id="chatSignIn">Sign in</button></div>';
    $('chatSignIn').onclick = () => openSignIn({ message: 'Sign in to read your chats.' });
    return;
  }
  if (!conversationId) {
    $('chatBody').innerHTML = '<p class="owner-form-error chat-error">No chat was picked.</p>';
    return;
  }
  await draw(true);
  timer = setInterval(() => document.visibilityState === 'visible' && draw(false), 20000);
});
