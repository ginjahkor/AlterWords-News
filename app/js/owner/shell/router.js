// The dashboard's address: #agents, #chats, #requests, ... #profile. Reading it and writing it, nothing else.
import { SECTION_IDS } from './section-bar.js?v=1';

export function sectionFromHash(fallback) {
  const h = window.location.hash.replace('#', '').split('/')[0];
  return SECTION_IDS.includes(h) ? h : fallback;
}

export function goSection(id) {
  if (window.location.hash !== `#${id}`) window.history.replaceState(null, '', `#${id}`);
}

export function onSectionChange(fn) {
  window.addEventListener('hashchange', () => fn(sectionFromHash(null)));
}
