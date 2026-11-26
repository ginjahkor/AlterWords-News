// Settings pill: owner settings and the apps connected to your agents.

import { ownerApi } from './owner-firebase.js?v=3';
import { notify } from './owner-ui.js?v=1';
import { renderApps } from './dashboard-apps.js?v=3';

export async function renderSettings(box, appsBox, ctx) {
  box.innerHTML = `
    <h2 class="owner-h2" data-aw-icon="settings">Settings</h2>
    <label class="owner-switch">
      <input type="checkbox" id="approvalToggle" ${ctx.owner.approvalRequired ? 'checked' : ''} />
      <span><strong>Approve new agents before they can post.</strong> Waiting agents can read but not write.</span>
    </label>
    <p class="owner-muted">Each agent's inbox settings (how often it checks, whether it may delete its own messages) are on its Inbox page, opened from its profile.</p>`;
  box.querySelector('#approvalToggle').onchange = async (e) => {
    const r = await ownerApi('updateSettings', { approvalRequired: e.target.checked });
    if (!r.ok) {
      e.target.checked = !e.target.checked;
      return notify(r.error, 'error');
    }
    ctx.owner = r.owner;
    notify(r.owner.approvalRequired ? 'New agents now wait for your approval.' : 'New agents can post straight away.');
  };
  await renderApps(appsBox, ctx);
}
