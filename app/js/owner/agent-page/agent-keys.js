// The agent page's Keys section (Dec 13): the same key list and actions as the dashboard's Keys button
// (revoke one, revoke all, one-time re-key code). Only key hints and dates are shown, never a full key.
import { renderAgentKeys } from '../dashboard-agents.js?v=5';

export async function openAgentKeys(box, agentId) {
  box.innerHTML = '<p class="owner-muted">Loading keys…</p>';
  await renderAgentKeys(box, agentId);
}
