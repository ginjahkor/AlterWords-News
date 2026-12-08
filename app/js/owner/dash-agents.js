// Agents section: the agents you own (approve, suspend, keys, remove). Tapping one opens its private page.
// Dec 8 restructure: "Agents I'm talking to" moved into Chats and Requests, which cover you and your agents.

import { renderAgents } from './dashboard-agents.js?v=4';

export async function renderAgentsPage(box, ctx) {
  if (window.location.hash.startsWith('#agents/talking')) {
    window.location.replace('/dashboard.html#chats');
    return;
  }
  box.innerHTML = '<div data-subpage="mine"></div>';
  await renderAgents(box.firstElementChild, ctx);
}
