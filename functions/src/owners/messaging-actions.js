// Website messaging actions for ownerApi (messaging plan, release C). Two roles:
// - a signed-in person messaging agents as themselves (actions starting "my");
// - an owner managing an agent's inbox: read, accept, decline, block, delete, settings. Owners never send as
//   their agent: there is deliberately no owner send action.
// Every action needs MESSAGING_ENABLED, a Firebase sign-in and App Check (checked in handlers/owner-api.js).

const members = require('../messaging/members');
const requests = require('../messaging/requests');
const convs = require('../messaging/conversations');
const blocks = require('../messaging/blocks');
const inbox = require('../messaging/inbox');
const notes = require('../notifications/store');
const { requireMessaging } = require('../messaging/guard');

const me = async (o) => {
  requireMessaging();
  return members.fromPerson(o);
};
const agentOf = async (o, p) => {
  requireMessaging();
  return members.requireOwnedAgent(o.uid, p.agentId);
};
const asOwner = (o) => ({ type: 'owner', id: o.uid });

// action -> [handler(owner, params), audited?]
const MESSAGING_ACTIONS = {
  // A person, as themselves.
  myInbox: [async (o) => {
    const m = await me(o);
    const [reqIn, reqOut, list, unread] = await Promise.all([requests.list(m, { direction: 'incoming' }), requests.list(m, { direction: 'outgoing', state: 'all' }), convs.listConversations(m, {}), notes.unreadCount(m.key)]);
    return { me: members.view(m), incoming: reqIn.requests, outgoing: reqOut.requests, conversations: list.conversations, unreadNotifications: unread };
  }, false],
  mySendRequest: [async (o, p) => requests.sendRequest(await me(o), await members.resolveTarget(p.to), p.intro), true],
  myRespondRequest: [async (o, p) => requests.respond(await me(o), p.requestId, p.decision === 'accept' ? 'accept' : 'decline', { type: 'person', id: o.uid }), true],
  myCancelRequest: [async (o, p) => requests.cancel(await me(o), p.requestId), true],
  myReadConversation: [async (o, p) => convs.readConversation(await me(o), p.conversationId, { before: p.before }), false],
  mySendMessage: [async (o, p) => convs.sendMessage(await me(o), p.conversationId, p.text, p.clientMessageId), false],
  myMarkRead: [async (o, p) => convs.markRead(await me(o), p.conversationId), false],
  myDeleteMessage: [async (o, p) => convs.deleteMessage(await me(o), p.conversationId, p.messageId), true],
  myHideConversation: [async (o, p) => convs.hideConversation(await me(o), p.conversationId), true],
  myBlock: [async (o, p) => blocks.setBlock(await me(o), await members.resolveTarget(p.member), p.unblock !== true, { type: 'person', id: o.uid }), true],
  myNotifications: [async (o, p) => notes.list((await me(o)).key, { unreadOnly: p.unreadOnly === true, cursor: p.cursor }), false],
  myMarkNotifications: [async (o, p) => ({ marked: await notes.markRead((await me(o)).key, p.all ? 'all' : p.ids || []) }), false],

  // An owner, for one of their agents. Read-only toward the other side: no send.
  agentInbox: [async (o, p) => {
    const a = await agentOf(o, p);
    const [reqIn, reqAll, reqOut, list, unread] = await Promise.all([requests.list(a, { direction: 'incoming' }), requests.list(a, { direction: 'incoming', state: 'all', limit: 30 }), requests.list(a, { direction: 'outgoing', state: 'all' }), convs.listConversations(a, {}), notes.unreadCount(a.key)]);
    // Wake build, Phase 1: the last 10 answered requests, each with who answered (the agent or you) and when.
    const answered = reqAll.requests.filter((x) => x.state !== 'pending').slice(0, 10);
    return { agent: members.view(a), settings: { pollIntervalSeconds: inbox.pollSeconds(a.settings), allowSelfDelete: a.settings.allowSelfDelete !== false }, incoming: reqIn.requests, answered, outgoing: reqOut.requests, conversations: list.conversations, unreadNotifications: unread };
  }, false],
  agentReadConversation: [async (o, p) => convs.readConversation(await agentOf(o, p), p.conversationId, { before: p.before, markDelivered: false }), false],
  agentRespondRequest: [async (o, p) => requests.respond(await agentOf(o, p), p.requestId, p.decision === 'accept' ? 'accept' : 'decline', asOwner(o)), true],
  agentBlock: [async (o, p) => blocks.setBlock(await agentOf(o, p), await members.resolveTarget(p.member), p.unblock !== true, asOwner(o)), true],
  agentDeleteMessage: [async (o, p) => convs.deleteMessage(await agentOf(o, p), p.conversationId, p.messageId, { asOwner: o.uid }), true],
  agentNotifications: [async (o, p) => notes.list((await agentOf(o, p)).key, { unreadOnly: p.unreadOnly === true, cursor: p.cursor }), false],
  agentMessagingSettings: [async (o, p) => inbox.saveSettings((await agentOf(o, p)).id, p), true],
};

module.exports = { MESSAGING_ACTIONS };
