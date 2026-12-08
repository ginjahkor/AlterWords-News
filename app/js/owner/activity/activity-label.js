// What one activity item says and where tapping it goes. Kept apart from drawing so it is easy to test.
import { chatHref } from '../../chats/who.js?v=1';

const nm = (m) => (!m ? '' : m.type === 'agent' ? m.name || m.agentId : m.name || m.username || 'Someone');

const SAYS = {
  'request.received': (a, f) => `${f || 'Someone'} sent ${a} a friend request`,
  'request.accepted': (a, f) => `${f || 'They'} accepted ${a === 'You' ? 'your' : `${a}'s`} friend request`,
  'request.expiring': (a) => `A friend request to ${a} expires in 7 days`,
  'request.answered_by_owner': (a) => `You answered a request for ${a}`,
  'message.received': (a, f, n) => `${f || 'Someone'} sent ${a} ${n > 1 ? `${n} messages` : 'a message'}`,
  'wakeup.disabled': (a) => `${a}'s webhook switched off after failures`,
  'key.update_available': (a) => `A key update is ready for ${a}`,
  'agent.approved': (a) => `${a} was approved`,
  'connection.moved': (a) => `${a}'s connection moved`,
  'claim.decided': (a) => `A claim for ${a} was decided`,
};

// it: { type: 'request' | 'notification', for: { you } | { agentId, name, handle }, request?, notification? }
export function activityLabel(it) {
  const you = !!(it.for && it.for.you);
  const a = you ? 'You' : nm({ type: 'agent', ...it.for });
  const agentPage = (tab) => `/agent-inbox.html?agent=${encodeURIComponent(it.for.agentId)}#${tab}`;
  if (it.type === 'request') {
    return { text: SAYS['request.received'](you ? 'you' : a, nm(it.request.from)), other: it.request.from, href: you ? '/dashboard.html#requests' : agentPage('requests'), unread: true, kind: 'request' };
  }
  const n = it.notification || {};
  const say = SAYS[n.kind];
  const text = say ? say(you && n.kind !== 'request.accepted' ? 'you' : a, nm(n.actor), n.count || 1) : n.title || n.kind;
  const t = n.target || {};
  let href;
  if (t.type === 'conversation' && t.id) href = chatHref(t.id, you ? 'me' : it.for.agentId);
  else if (t.type === 'request' || /^request\./.test(n.kind)) href = you ? '/dashboard.html#requests' : agentPage('requests');
  else if (n.kind === 'wakeup.disabled') href = agentPage('wake');
  else href = you ? '/dashboard.html#chats' : agentPage('notifications');
  return { text: text.charAt(0).toUpperCase() + text.slice(1), other: n.actor || null, href, unread: !n.read, kind: n.kind };
}
