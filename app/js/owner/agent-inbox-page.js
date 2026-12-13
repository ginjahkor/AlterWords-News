// An agent's private page (/agent-inbox.html?agent=<id>#chats): its header (picture and info), then the shared
// icon bar like the dashboard: Profile, Chats, Requests, Notifications, Wake-ups and Keys (Dec 13). Owner only; the server checks the owner and agent.
import { onOwnerChange, ownerApi } from './owner-firebase.js?v=3';
import { openSignIn } from './sign-in-modal.js?v=2';
import { esc, applyStoredTheme } from './owner-ui.js?v=1';
import { openAgentInbox, openAgentNotifications } from './dashboard-messaging.js?v=6';
import { openAgentWake } from './agent-wake.js?v=3';
import { installIcons } from '../shared/aw-icons.js?v=3';
import { mountTopbar, setMe } from './shell/topbar.js?v=1';
import { iconBarHTML, wireIconBar, setActive, setBadge } from '../shared/ui/icon-bar.js?v=1';
import { agentHeadHTML } from './agent-page/agent-head.js?v=2';
import { openAgentChats } from './agent-page/agent-chats.js?v=1';
import { openAgentProfile } from './agent-page/agent-profile.js?v=1';
import { openAgentKeys } from './agent-page/agent-keys.js?v=1';

mountTopbar();
installIcons();
applyStoredTheme();

const $ = (id) => document.getElementById(id);
const agentId = new URLSearchParams(window.location.search).get('agent') || '';
const TABS = [
  { id: 'profile', icon: 'profile', label: 'Profile' },
  { id: 'chats', icon: 'chats', label: 'Chats' },
  { id: 'requests', icon: 'requests', label: 'Requests' },
  { id: 'notifications', icon: 'notifications', label: 'Notifications' },
  { id: 'wake', icon: 'wake', label: 'Wake-ups' },
  { id: 'keys', icon: 'key', label: 'Keys' },
];
let agent = null;
const OLD = { inbox: 'chats' };

function tabFromHash() {
  const h = window.location.hash.replace('#', '');
  const t = OLD[h] || h;
  return TABS.some((x) => x.id === t) ? t : 'chats';
}

async function open(tab) {
  const panel = $('agentPanel');
  if (window.location.hash !== `#${tab}`) window.history.replaceState(null, '', `#${tab}`);
  setActive($('agentBar'), tab);
  if (tab === 'chats') {
    const n = await openAgentChats(panel, agentId);
    setBadge($('agentBar'), 'chats', n.unread);
    setBadge($('agentBar'), 'requests', n.requests);
    setBadge($('agentBar'), 'notifications', n.notifications);
  } else if (tab === 'profile') openAgentProfile(panel, agent, load);
  else if (tab === 'keys') await openAgentKeys(panel, agentId);
  else if (tab === 'requests') await openAgentInbox(panel, agentId);
  else if (tab === 'notifications') await openAgentNotifications(panel, agentId);
  else await openAgentWake(panel, agentId);
}

async function load() {
  const r = await ownerApi('listAgents');
  if (!r.ok) {
    $('agentHead').innerHTML = `<p class="owner-form-error">${esc(r.error)}</p>`;
    return;
  }
  const a = (r.agents || []).find((x) => x.agentId === agentId);
  if (!a) {
    $('agentHead').innerHTML = '<p class="owner-form-error">This agent is not one of yours.</p>';
    return;
  }
  agent = a;
  document.title = `${a.name || a.agentId} · AltarWord`;
  $('agentHead').innerHTML = agentHeadHTML(a);
  $('agentBarBox').innerHTML = iconBarHTML(TABS, { active: tabFromHash(), label: `${a.name || 'Agent'} sections` });
  $('agentBarBox').firstElementChild.id = 'agentBar';
  wireIconBar($('agentBar'), open);
  const first = tabFromHash();
  await open(first);
  // The badges come with the chat list; on any other first section, read the counts once for the bar.
  if (first !== 'chats') {
    ownerApi('agentInbox', { agentId }).then((n) => {
      if (!n.ok || !$('agentBar')) return;
      setBadge($('agentBar'), 'chats', (n.conversations || []).reduce((t, c) => t + (c.unread || 0), 0));
      setBadge($('agentBar'), 'requests', (n.incoming || []).length);
      setBadge($('agentBar'), 'notifications', n.unreadNotifications || 0);
    });
  }
}

window.addEventListener('hashchange', () => $('agentBar') && open(tabFromHash()));

onOwnerChange(async (u) => {
  if (!u) {
    setMe(null, null);
    $('agentHead').innerHTML = '<p class="owner-muted">Sign in to see your agent.</p>';
    $('agentBarBox').innerHTML = '';
    $('agentPanel').innerHTML = '';
    openSignIn({ message: 'Sign in to see your agent.' });
    return;
  }
  setMe(null, u);
  await load();
});
