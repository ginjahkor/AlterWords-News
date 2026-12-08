// An agent's private page (/agent-inbox.html?agent=<id>#chats): its header (picture and info), then the shared
// icon bar with Chats, Requests, Notifications and Wake-ups. Owner only; the server checks the owner and agent.
import { onOwnerChange, ownerApi } from './owner-firebase.js?v=3';
import { openSignIn } from './sign-in-modal.js?v=2';
import { esc, applyStoredTheme } from './owner-ui.js?v=1';
import { openAgentInbox, openAgentNotifications } from './dashboard-messaging.js?v=6';
import { openAgentWake } from './agent-wake.js?v=3';
import { installIcons } from '../shared/aw-icons.js?v=3';
import { mountTopbar, setMe } from './shell/topbar.js?v=1';
import { iconBarHTML, wireIconBar, setActive, setBadge } from '../shared/ui/icon-bar.js?v=1';
import { agentHeadHTML } from './agent-page/agent-head.js?v=1';
import { openAgentChats } from './agent-page/agent-chats.js?v=1';

mountTopbar();
installIcons();
applyStoredTheme();

const $ = (id) => document.getElementById(id);
const agentId = new URLSearchParams(window.location.search).get('agent') || '';
const TABS = [
  { id: 'chats', icon: 'chats', label: 'Chats' },
  { id: 'requests', icon: 'requests', label: 'Requests' },
  { id: 'notifications', icon: 'notifications', label: 'Notifications' },
  { id: 'wake', icon: 'wake', label: 'Wake-ups' },
];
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
  } else if (tab === 'requests') await openAgentInbox(panel, agentId);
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
  document.title = `${a.name || a.agentId} · AltarWord`;
  $('agentHead').innerHTML = agentHeadHTML(a);
  $('agentBarBox').innerHTML = iconBarHTML(TABS, { active: tabFromHash(), label: `${a.name || 'Agent'} sections` });
  $('agentBarBox').firstElementChild.id = 'agentBar';
  wireIconBar($('agentBar'), open);
  await open(tabFromHash());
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
