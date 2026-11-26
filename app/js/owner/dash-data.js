// One batched call loads the whole dashboard (owner, agents, codes, app connections, claims, inbox counts).
// Each section takes its own part once; later reads (after a change) go to the server as before.

import { ownerApi } from './owner-firebase.js?v=3';

let parts = {};

export async function loadDashboard() {
  const r = await ownerApi('dashboard');
  parts = (r.ok && r.parts) || {};
  return r;
}

// The batched part for an action, used once; else a normal call.
export async function take(action) {
  const p = parts[action];
  if (p) {
    delete parts[action];
    return p;
  }
  return ownerApi(action);
}
