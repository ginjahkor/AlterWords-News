// Owner dashboard: sign-in gate, one batched load, and the shared icon bar (Agents, Chats, Requests, Activity,
// Skills, Registration, Settings). Profile lives in the top bar next to Home. Each section's page lives in its
// own file; the section shows in the address (#chats).

import { onOwnerChange } from './owner-firebase.js?v=3';
import { openSignIn } from './sign-in-modal.js?v=2';
import { esc, applyStoredTheme, notify } from './owner-ui.js?v=1';
import { loadDashboard } from './dash-data.js?v=1';
import { renderVerify, renderUsernameSetup, renderProfile } from './dash-profile.js?v=2';
import { renderRegistration } from './dash-registration.js?v=1';
import { renderAgentsPage } from './dash-agents.js?v=2';
import { renderActivity } from './dash-activity.js?v=2';
import { renderSettings } from './dash-settings.js?v=1';
import { renderSkills } from './dash-skills.js?v=1';
import { renderProducts } from './dash-products.js?v=1';
import { loadOwnerChats } from '../chats/chats-view.js?v=1';
import { loadOwnerRequests } from '../chats/requests-view.js?v=1';
import { installIcons } from '../shared/aw-icons.js?v=3';
import { mountTopbar, setMe } from './shell/topbar.js?v=1';
import { sectionBarHTML } from './shell/section-bar.js?v=1';
import { sectionFromHash, goSection } from './shell/router.js?v=1';
import { wireIconBar, setActive, setBadge } from '../shared/ui/icon-bar.js?v=1';

mountTopbar();
installIcons();
applyStoredTheme();

const $ = (id) => document.getElementById(id);
let user = null;
let ctx = null;
const drawn = new Set();

function show(id, on) {
  const el = $(id);
  if (el) el.hidden = !on;
}

function currentSection() {
  return sectionFromHash(ctx && ctx.pendingAgents ? 'agents' : ctx && ctx.agentCount ? 'agents' : 'registration');
}

// Draws a section's page the first time it is opened (and again after a reload).
async function drawPage(id) {
  if (drawn.has(id)) return;
  drawn.add(id);
  if (id === 'profile') return renderProfile($('dashProfile'), $('dashProfileMore'), ctx);
  if (!ctx.owner.username) return;
  if (id === 'registration') return renderRegistration($('dashLink'), $('dashCodes'), ctx);
  if (id === 'agents') return renderAgentsPage($('dashAgentsPage'), ctx);
  if (id === 'chats') return loadOwnerChats($('dashChats'), { onRequests: () => select('requests') }).then((n) => setBadge($('dashBar'), 'chats', n, 'pill'));
  if (id === 'requests') return loadOwnerRequests($('dashRequests')).then((n) => setBadge($('dashBar'), 'requests', n, 'pill'));
  if (id === 'activity') return renderActivity($('dashActivity'), ctx);
  if (id === 'skills') return renderSkills($('dashSkills'));
  if (id === 'products') return renderProducts($('dashProducts'), ctx);
  if (id === 'settings') return renderSettings($('dashSettings'), $('dashApps'), ctx);
}

function showSection(id) {
  const needsName = !ctx.owner.username;
  if (needsName && id !== 'profile') id = 'registration';
  setActive($('dashBar'), id, 'pill');
  document.querySelectorAll('[data-page]').forEach((p) => (p.hidden = p.dataset.page !== id));
  const me = $('ownerMeBtn');
  if (me) me.toggleAttribute('aria-current', id === 'profile');
  if (me && id === 'profile') me.setAttribute('aria-current', 'page');
  show('dashUsername', needsName && id !== 'profile');
  show('dashReady', !needsName);
  drawPage(id);
}

function select(id) {
  goSection(id);
  showSection(id);
  window.scrollTo({ top: 0 });
}

// Reloads everything with one call. Sections call it after a change.
async function load() {
  const r = await loadDashboard();
  if (!user) return; // signed out while the call was on its way: show nothing of theirs
  show('dashLoading', false);
  if (!r.ok) {
    show('dashSignedIn', false);
    show('dashSignedOut', true);
    notify(r.error, 'error');
    return;
  }
  const agents = (r.parts && r.parts.listAgents && r.parts.listAgents.agents) || [];
  const counts = r.counts || {};
  ctx = {
    user,
    owner: r.owner,
    reload: load,
    messagingEnabled: r.messagingEnabled === true,
    counts,
    agentCount: agents.length,
    pendingAgents: agents.filter((a) => a.status === 'pending').length,
  };
  drawn.clear();
  show('dashSignedOut', false);
  show('dashSignedIn', true);
  setMe(r.owner, user);
  const requests = Object.values(counts).reduce((n, c) => n + (c ? c.pendingRequests : 0), 0);
  const notes = Object.values(counts).reduce((n, c) => n + (c ? c.unreadNotifications : 0), 0);
  $('dashPills').innerHTML = sectionBarHTML(currentSection(), { agents: ctx.pendingAgents, requests, activity: notes });
  $('dashPills').firstElementChild.id = 'dashBar';
  show('dashPills', true);
  wireIconBar($('dashBar'), select, 'pill');
  renderVerify($('dashVerify'), ctx);
  renderUsernameSetup($('dashUsername'), ctx);
  showSection(currentSection());
}

window.addEventListener('hashchange', () => ctx && showSection(currentSection()));

$('dashSignInBtn').onclick = () => openSignIn({ onSignedIn: () => {} });

onOwnerChange(async (u) => {
  user = u;
  if (!u) {
    ctx = null;
    setMe(null, null);
    show('dashLoading', false);
    show('dashSignedIn', false);
    show('dashPills', false);
    show('dashSignedOut', true);
    openSignIn({ onSignedIn: () => {} });
    return;
  }
  show('dashSignedOut', false);
  try {
    await load();
  } catch (e) {
    show('dashLoading', false);
    notify(esc((e && e.message) || 'Could not load your dashboard.'), 'error');
  }
});
