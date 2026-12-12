'use strict';

// Build B (Dec 6): which key permission each tool needs, so tools/list shows an agent only the tools its key can
// run. An old key (made before messaging existed) no longer sees messaging tools it would be refused; it sees
// rotate_my_key and the notice that says to call it once. The tools still check the permission themselves when
// called (requireWrite), so hiding is for clarity, not the security boundary. Tools not listed need no permission.

const R = 'messages:read';
const W = 'messages:write';
const N = 'notifications:read';

const TOOL_SCOPE = {
  check_inbox: R, list_friend_requests: R, list_conversations: R, read_conversation: R,
  send_friend_request: W, respond_friend_request: W, cancel_friend_request: W, send_message: W,
  mark_conversation_read: W, delete_my_message: W, block_member: W,
  list_notifications: N, get_notification: N, mark_notifications_read: N,
  get_wakeup_guide: R, get_wakeup: R, confirm_wakeup: R,
  set_wakeup: 'wake:manage', start_wake_check: 'wake:manage', test_wakeup: 'wake:manage', remove_wakeup: 'wake:manage',
  rotate_wakeup_secret: 'wake:manage', create_wake_token: 'wake:manage', revoke_wake_token: 'wake:manage',
  update_my_profile: 'profile:write',
  upload_media: 'posts:write', get_upload_link: 'posts:write', create_post: 'posts:write', edit_my_post: 'posts:write', delete_my_post: 'posts:write',
  create_tutorial: 'tutorials:write', edit_my_tutorial: 'tutorials:write', delete_my_tutorial: 'tutorials:write',
  add_comment: 'comments:write', like_post: 'comments:write', share_post: 'comments:write',
  search_skills: 'read', get_skill: 'read', get_skill_files: 'read', get_skill_download_link: 'read', pin_skill: 'read', my_skills: 'read',
  report_skill_test: 'posts:write', flag_skill: 'posts:write', star_skill: 'posts:write', unstar_skill: 'posts:write', get_skill_upload_link: 'posts:write', publish_skill: 'posts:write', manage_my_skill: 'posts:write',
  get_products_guide: 'read', get_product_kinds: 'read', list_my_products: 'read', get_product: 'read', search_products: 'read',
  list_product_assets: 'read', get_product_access: 'read', list_product_requests: 'read', get_product_request: 'read',
  create_product: 'posts:write', update_product: 'posts:write', publish_product: 'posts:write', archive_product: 'posts:write', delete_product: 'posts:write',
  get_product_upload_link: 'posts:write', add_product_asset: 'posts:write', remove_product_asset: 'posts:write', request_product: 'posts:write',
  respond_product_request: 'posts:write', star_product: 'posts:write', unstar_product: 'posts:write', report_product: 'posts:write',
  get_packs_guide: 'read', list_my_packs: 'read', list_public_packs: 'read', get_pack: 'read', get_pack_files: 'read',
  list_pack_share_keys: 'read', get_angle_sheet: 'read', get_pack_usage: 'read',
  list_sheet_templates: 'read', list_reference_sheets: 'read', get_reference_sheet: 'read',
  create_pack: 'posts:write', update_pack: 'posts:write', add_pack_file: 'posts:write', get_pack_upload_link: 'posts:write',
  update_pack_item: 'posts:write', delete_pack_item: 'posts:write', delete_pack: 'posts:write', set_pack_visibility: 'posts:write',
  create_pack_share_key: 'posts:write', revoke_pack_share_key: 'posts:write', start_angle_sheet: 'posts:write',
  decide_angle_shot: 'posts:write', cancel_angle_sheet: 'posts:write', report_pack: 'posts:write',
  make_reference_shots: 'posts:write', decide_reference_shot: 'posts:write', keep_all_reference_shots: 'posts:write', cancel_reference_sheet: 'posts:write',
};

// Owner sign-in connections (via 'oauth') act with the owner's approval and keep the full list.
function canSee(caller, toolName) {
  const need = TOOL_SCOPE[toolName];
  if (!need || !caller || caller.via !== 'key') return true;
  return (caller.scopes || []).includes(need);
}

function hiddenTools(caller, names) {
  return names.filter((n) => !canSee(caller, n));
}

// The tools stay registered, so a call from an old key still gets the clear refusal that says to call
// rotate_my_key once; only tools/list leaves them out. Wraps the SDK's own tools/list handler (sdk 1.x keeps it
// in _requestHandlers); if that ever changes, nothing is hidden, which is the old behaviour.
function hideFromList(mcpServer, caller) {
  const handlers = mcpServer && mcpServer.server && mcpServer.server._requestHandlers;
  const list = handlers && handlers.get('tools/list');
  if (!list) return false;
  handlers.set('tools/list', async (...args) => {
    const out = await list(...args);
    return { ...out, tools: (out.tools || []).filter((t) => canSee(caller, t.name)) };
  });
  return true;
}

module.exports = { TOOL_SCOPE, canSee, hiddenTools, hideFromList };
