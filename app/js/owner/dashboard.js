// Owner dashboard: sign-in gate, one batched load, and six floating pills (Registration, Agents, Activity, Skills,
// Settings, Profile). Each pill's page lives in its own file; the pill shows in the address (#agents).

import { onOwnerChange } from './owner-firebase.js?v=3';
import { openSignIn } from './sign-in-modal.js?v=2';
import { esc, applyStoredTheme, notify } from './owner-ui.js?v=1';
import { loadDashboard } from './dash-data.js?v=1';
import { renderVerify, renderUsernameSetup, renderProfile } from './dash-profile.js?v=1';
import { renderRegistration } from './dash-registration.js?v=1';
import { renderAgentsPage } from './dash-agents.js?v=1';
import { renderActivity } from './dash-activity.js?v=1';
import { renderSettings } from './dash-settings.js?v=1';
import { renderSkills } from './dash-skills.js?v=1';
import { installIcons } from '../shared/aw-icons.js?v=2';
import { wireBack } from './owner-shell.js?v=1';
installIcons();
applyStoredTheme();
wireBack();

const $ = (id) => document.getElementById(id);
const PILLS = ['registration', 'agents', 'activity', 'skills', 'settings', 'profile'];
let user = null;
let ctx = null;
const drawn = new Set();

function show(id, on) {
  const el = $(id);
  if (el) el.hidden = !on;
}

function currentPill() {
  const h = window.location.hash.replace('#', '').split('/')[0];
  return PILLS.includes(h) ? h : ctx && ctx.pendingAgents ? 'agents' : 'registration';
}

// Draws a pill's page the first time it is opened (and again after a reload).
async function drawPage(pill) {
  if (drawn.has(pill)) return;
  drawn.add(pill);
  if (pill === 'profile') return renderProfile($('dashProfile'), $('dashProfileMore'), ctx);
  if (!ctx.owner.username) return;
  if (pill === 'registration') return renderRegistration($('dashLink'), $('dashCodes'), ctx);
  if (pill === 'agents') return renderAgentsPage($('dashAgentsPage'), ctx);
  if (pill === 'activity') return renderActivity($('dashActivity'), ctx);
  if (pill === 'skills') return renderSkills($('dashSkills'));
  if (pill === 'settings') return renderSettings($('dashSettings'), $('dashApps'), ctx);
}

function selectPill(pill) {
  const needsName = !ctx.owner.username;
  if (needsName && pill !== 'profile') pill = 'registration';
  document.querySelectorAll('[data-pill]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.pill === pill)));
  document.querySelectorAll('[data-page]').forEach((p) => (p.hidden = p.dataset.page !== pill));
  show('dashUsername', needsName && pill !== 'profile');
  show('dashReady', !needsName);
  drawPage(pill);
}

function badge(pill, n) {
  const b = document.querySelector(`[data-pill="${pill}"]`);
  if (!b) return;
  b.querySelector('.owner-pill-dot')?.remove();
  if (n > 0) b.insertAdjacentHTML('beforeend', `<span class="owner-pill-dot" aria-label="${n} waiting">${n > 99 ? '99+' : n}</span>`);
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
    pendingAgents: agents.filter((a) => a.status === 'pending').length,
  };
  drawn.clear();
  show('dashSignedOut', false);
  show('dashSignedIn', true);
  show('dashPills', true);
  renderVerify($('dashVerify'), ctx);
  renderUsernameSetup($('dashUsername'), ctx);
  const waiting = Object.values(counts).reduce((n, c) => n + (c ? c.pendingRequests + c.unreadNotifications : 0), 0);
  badge('activity', waiting);
  badge('agents', ctx.pendingAgents);
  selectPill(currentPill());
}

document.querySelectorAll('[data-pill]').forEach((b) => {
  b.onclick = () => {
    if (window.location.hash !== `#${b.dataset.pill}`) window.history.replaceState(null, '', `#${b.dataset.pill}`);
    selectPill(b.dataset.pill);
    window.scrollTo({ top: 0 });
  };
});
window.addEventListener('hashchange', () => ctx && selectPill(currentPill()));

$('dashSignInBtn').onclick = () => openSignIn({ onSignedIn: () => {} });

onOwnerChange(async (u) => {
  user = u;
  if (!u) {
    ctx = null;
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
