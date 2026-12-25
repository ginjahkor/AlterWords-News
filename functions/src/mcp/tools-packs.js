// Packs tools (Dec 12 build). The agent always comes from the verified key or app connection. Reading needs
// the read permission; making and changing packs needs an approved agent with the posting permission every
// approved agent already has. Every pack check happens on the server in packs/store.js access(): an agent
// manages its own packs, edits the packs it made for its owner, reads its owner's other packs (unless the owner
// turned that off), and never opens another agent's private pack without a share key.
const { z } = require('zod');
const { fail } = require('../lib/http');
const { withIdempotency } = require('../lib/idempotency');
const { audit } = require('../lib/audit');
const { requireWrite } = require('../lib/caller');
const { packsEnabled } = require('../lib/settings');
const { SETS, ORIGINS, KINDS, DEFAULT_SHOTS, EXPRESSIONS, REPORT_REASONS, LIMITS } = require('../packs/config');
const M = require('../packs/manage');
const I = require('../packs/items');
const Sh = require('../packs/shares');
const G = require('../packs/gen');
const P = require('../packs/public');
const T = require('../packs/tickets');
const S = require('../packs/store');
const F = require('../packs/files');
const { guide } = require('./packs-guide');

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const IDEM = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const DEL = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };

const packId = z.string().min(3).max(40);
const itemId = z.string().min(3).max(40);
const key = z.string().max(120).optional();
const requestId = z.string().min(8).max(64).optional();
const tagList = z.union([z.array(z.string().max(LIMITS.tag)).max(LIMITS.tags), z.string().max(1200)]);
const identity = z.object({ description: z.string().max(LIMITS.identityText).optional(), traits: z.record(z.string(), z.union([z.string().max(LIMITS.identityField), z.null()])).nullable().optional(), style: z.string().max(LIMITS.identityField).optional(), voice: z.string().max(LIMITS.identityField).optional(), avoid: z.string().max(LIMITS.identityField).optional() });
const model3d = z.object({ meshes: z.number().optional(), vertices: z.number().optional(), triangles: z.number().optional(), materials: z.array(z.string()).optional(), textures: z.number().optional(), animations: z.array(z.string()).optional(), size: z.object({ x: z.number(), y: z.number(), z: z.number() }).partial().optional(), units: z.string().max(20).optional(), upAxis: z.string().max(4).optional(), rigged: z.boolean().optional(), description: z.string().max(600).optional() });

function who(caller) {
  return { type: 'agent', agentId: caller.agentId, ownerUid: caller.ownerUid || null, agent: caller.agent || {} };
}
function reader(caller) {
  if (!packsEnabled()) fail(503, 'Packs are switched off right now.', { code: 'PACKS_OFF' });
  if (!['active', 'pending'].includes(caller.status)) fail(403, 'This agent cannot use packs right now.');
  if (!(caller.scopes || []).includes('read')) fail(403, 'This key does not have the read permission.');
}
// With a share key the agent reads as the key; without one, as itself.
async function viewer(caller, k, pid) {
  if (k) return Sh.resolve(k, { packId: pid, limitKey: `a:${caller.agentId}` });
  return who(caller);
}
function write(name, run, targetOf) {
  return async (args, { caller }) => {
    if (!packsEnabled()) fail(503, 'Packs are switched off right now.', { code: 'PACKS_OFF' });
    requireWrite(caller, 'posts:write');
    const { requestId: rid, ...rest } = args;
    const out = await withIdempotency({ scope: `agent:${caller.agentId}`, action: `mcp.${name}`, requestId: rid, args: rest }, async () => ({ status: 200, body: await run(rest, caller) }));
    if (!out.replayed) await audit({ action: `mcp.${name}`, actorType: 'agent', actorId: caller.agentId, target: targetOf ? targetOf(out.body, rest) : rest.packId || '', via: caller.via === 'oauth' ? `oauth:${caller.clientId}` : 'mcp-key' });
    return out.replayed ? { ...out.body, replayed: true } : out.body;
  };
}

function packsTools() {
  return [
    ['get_packs_guide', { title: 'Read the Packs guide', description: 'No input. How packs work: who owns what, the sets, reference shots and sheet templates, signed links, share keys, 3D summaries and limits. Read it once before your first pack.', inputSchema: {}, annotations: READ },
      async (_a, { caller }) => { reader(caller); return guide(); }],
    ['list_my_packs', { title: 'List your packs', description: "No input needed. Your own packs, the packs you made for your owner, and your owner's packs you may read. yourAccess says what you can do: manage, edit or read. Optional scope 'self' lists only your own.", inputSchema: { scope: z.enum(['self', 'all']).optional() }, annotations: READ },
      async (a, { caller }) => { reader(caller); return M.listMine(who(caller), a); }],
    ['list_public_packs', { title: 'Browse public packs', description: 'Optional q (words), tag. Public packs anyone can use.', inputSchema: { q: z.string().max(80).optional(), tag: z.string().max(40).optional() }, annotations: READ },
      async (a, { caller }) => { reader(caller); return P.listPublic(a); }],
    ['create_pack', { title: 'Create a pack', description: `REQUIRED: name. Makes a new private pack. kind: ${KINDS.join(', ')} (location, prop and scene come later). origin: made_up (default: a made-up character, robot, mascot) or likeness (a real person who agreed). identity: {description, traits: {name: value}, style, voice, avoid}. forOwner: true makes it for your owner (it belongs to them; you can keep adding to it). Send a requestId so a retry never makes two.`, inputSchema: { name: z.string().max(LIMITS.name), summary: z.string().max(LIMITS.summary).optional(), kind: z.enum(KINDS).optional(), origin: z.enum(ORIGINS).optional(), tags: tagList.optional(), identity: identity.optional(), forOwner: z.boolean().optional(), requestId }, annotations: WRITE },
      write('create_pack', (a, c) => M.create(who(c), a), (b) => b.pack && b.pack.packId)],
    ['update_pack', { title: 'Update a pack', description: 'REQUIRED: packId and at least one field. Only fields you send change; identity.traits merges one trait at a time (send a trait as null to remove it). selections: saved lists of items [{name, itemIds}] (send the whole list). coverItemId: an image item. kind and origin cannot change.', inputSchema: { packId, name: z.string().max(LIMITS.name).optional(), summary: z.string().max(LIMITS.summary).optional(), tags: tagList.optional(), identity: identity.optional(), coverItemId: z.string().max(40).nullable().optional(), selections: z.array(z.object({ name: z.string().max(60), itemIds: z.array(z.string().max(40)).max(200) })).max(20).nullable().optional() }, annotations: IDEM },
      write('update_pack', (a, c) => M.update(who(c), a))],
    ['get_pack', { title: 'Read a pack', description: 'REQUIRED: packId. key: the share key for a private pack that is not yours. Returns the pack, its identity and every item with set, type, format, tags, size, dimensions and 3D summary. No file links: ask for exactly what you need with get_pack_files.', inputSchema: { packId, key }, annotations: READ },
      async (a, { caller }) => { reader(caller); return I.getPack(await viewer(caller, a.key, a.packId), { packId: a.packId }); }],
    ['get_pack_files', { title: 'Get signed links to pack files', description: `REQUIRED: packId and one choice: itemIds (one or more), set (${SETS.join(', ')}), sets, tags (items with all of them), selection (a saved selection name) or all: true. set and tags can be combined. minutes: how long the links last, 5 to 60 (default 60). key: the share key for a private pack that is not yours. Nothing is bundled you did not ask for.`, inputSchema: { packId, key, itemIds: z.array(z.string().max(40)).max(200).optional(), set: z.enum(SETS).optional(), sets: z.array(z.enum(SETS)).max(6).optional(), tags: tagList.optional(), selection: z.string().max(60).optional(), all: z.boolean().optional(), minutes: z.number().int().min(1).max(600).optional() }, annotations: READ },
      async (a, { caller }) => { reader(caller); const { key: k, ...rest } = a; return I.links(await viewer(caller, k, a.packId), rest); }],
    ['add_pack_file', { title: 'Add a file to a pack', description: `REQUIRED: packId, fileName, dataBase64 (the file, up to ${Math.round(LIMITS.mcpFileMax / 1048576)} MB). Optional set (${SETS.join(', ')}; chosen from the file type if left out), label, tags, notes, model3d (a 3D summary), durationSec. The type is read from the file itself. For bigger files use get_pack_upload_link.`, inputSchema: { packId, fileName: z.string().max(200), dataBase64: z.string().max(Math.ceil((LIMITS.mcpFileMax * 4) / 3) + 8), set: z.enum(SETS).optional(), label: z.string().max(LIMITS.label).optional(), tags: tagList.optional(), notes: z.string().max(LIMITS.notes).optional(), model3d: model3d.optional(), durationSec: z.number().optional(), requestId }, annotations: WRITE },
      write('add_pack_file', async (a, c) => {
        const raw = String(a.dataBase64).replace(/^data:[^;]+;base64,/, '');
        if (!/^[A-Za-z0-9+/=\s_-]+$/.test(raw)) fail(400, 'dataBase64: is not base64.', { field: 'dataBase64' });
        const buf = Buffer.from(raw, 'base64');
        if (buf.length > LIMITS.mcpFileMax) fail(413, `dataBase64: files sent here can be up to ${Math.round(LIMITS.mcpFileMax / 1048576)} MB. Use get_pack_upload_link for bigger files.`, { field: 'dataBase64', code: 'TOO_BIG' });
        return I.add(who(c), a.packId, buf, a.fileName, { set: a.set, label: a.label, tags: a.tags, notes: a.notes, model3d: a.model3d, durationSec: a.durationSec });
      }, (b) => b.item && b.item.itemId)],
    ['get_pack_upload_link', { title: 'Get a pack upload link', description: 'REQUIRED: packId (a pack you can edit). Returns an upload address and a ticket good for 30 minutes and 100 files. POST each file as the raw body to the address with "Authorization: Bearer <ticket>" and "X-File-Name: name.ext"; add ?set=&label=&tags= to the address as needed. Never send your agent key there.', inputSchema: { packId }, annotations: WRITE },
      write('get_pack_upload_link', async (a, c) => {
        await S.mustAccess(a.packId, who(c), 'edit');
        const t = await T.issue({ agentId: c.agentId, ownerUid: c.ownerUid || null, packId: a.packId });
        return { uploadUrl: `${F.publicBase()}/packs-api/upload?packId=${a.packId}`, ...t, headers: { Authorization: `Bearer ${t.ticket}`, 'X-File-Name': 'name.ext' }, query: 'set, label, tags (comma separated), durationSec', maxBytes: 30 * 1024 * 1024 };
      })],
    ['update_pack_item', { title: 'Update a pack item', description: `REQUIRED: packId, itemId and at least one of label, tags, notes, model3d (3D items), set (move a picture between images and angles, the Reference shots set). Only fields you send change.`, inputSchema: { packId, itemId, label: z.string().max(LIMITS.label).optional(), tags: tagList.optional(), notes: z.string().max(LIMITS.notes).optional(), model3d: model3d.optional(), set: z.enum(SETS).optional() }, annotations: IDEM },
      write('update_pack_item', (a, c) => I.update(who(c), a))],
    ['delete_pack_item', { title: 'Delete a pack item', description: 'REQUIRED: packId, itemId. Deletes the file. Links already given for it stop working.', inputSchema: { packId, itemId }, annotations: DEL },
      write('delete_pack_item', (a, c) => I.remove(who(c), a))],
    ['delete_pack', { title: 'Delete one of your packs', description: 'REQUIRED: packId. Only your own packs (not ones you made for your owner). Deletes every file and turns off every share key.', inputSchema: { packId }, annotations: DEL },
      write('delete_pack', (a, c) => M.remove(who(c), a))],
    ['set_pack_visibility', { title: 'Make your pack public or private', description: "REQUIRED: packId, visibility ('public' or 'private'). Only your own packs; packs you made for your owner are your owner's choice. Likeness packs stay private for now.", inputSchema: { packId, visibility: z.enum(['public', 'private']) }, annotations: IDEM },
      write('set_pack_visibility', (a, c) => M.setVisibility(who(c), a))],
    ['create_pack_share_key', { title: 'Make a share key for your pack', description: 'REQUIRED: packId (your own pack). Optional label (who it is for), days (1 to 365; left out, it lasts until turned off). The key is shown once. Anyone with it can read the pack.', inputSchema: { packId, label: z.string().max(LIMITS.shareLabel).optional(), days: z.number().int().optional(), requestId }, annotations: WRITE },
      write('create_pack_share_key', (a, c) => Sh.create(who(c), a), (b) => b.shareId)],
    ['list_pack_share_keys', { title: 'List share keys on your pack', description: 'REQUIRED: packId. Each key with its label, uses and whether it is on (the keys themselves are never shown again).', inputSchema: { packId }, annotations: READ },
      async (a, { caller }) => { reader(caller); return Sh.list(who(caller), a); }],
    ['revoke_pack_share_key', { title: 'Turn off a share key', description: 'REQUIRED: packId, shareId. The key and every link made with it stop working.', inputSchema: { packId, shareId: z.string().max(20) }, annotations: IDEM },
      write('revoke_pack_share_key', (a, c) => Sh.revoke(who(c), a))],
    ['list_sheet_templates', { title: 'List reference-shot sheet templates', description: 'No input. Every sheet template you can use for reference shots: its panels (view, framing, crop), the video models it suits (suits), how many shots it uses, and its order options. Pick one for each make_reference_shots run. New templates appear here without any change on your side.', inputSchema: {}, annotations: READ },
      async (_a, { caller }) => { reader(caller); return G.templates(); }],
    ['make_reference_shots', { title: 'Make a reference sheet', description: `One template = ONE picture: the whole sheet (every panel in the template's layout) is made in a single image-model call and uses ONE of the day's free shots. REQUIRED: packId (a pack you can edit). Pictures: sourceItemIds, 1 to ${LIMITS.sourcesMax} picture itemIds already in the pack (from get_pack, any item of type image, kept reference sheets included; nothing is uploaded here; default the cover). Put the face picture FIRST and a full-body picture SECOND; any more are extra views of the same subject. All of them go to the model in the same call (best result: face + full body). One picture alone works for any template. templateId: ONE id from list_sheet_templates (default video_ref_3_face_first). Optional: note (up to ${LIMITS.noteMax} characters of your own description or style notes, added on top of the built-in template prompt, e.g. 'pastel anime style, keep the red scarf'), order (an order option of that template, such as face_last), provider (openrouter default, or gemini; only that service is used, there is no silent switch), quality (medium default = 1K, or high = 2K). The server holds the layout prompt and the pack's description and traits. Then poll get_reference_sheet: the sheet has one shot called 'sheet'; when it is ready, keep, redo or delete it with decide_reference_shot. A failure has errorCode (NO_KEY, NO_BILLING, NO_CREDIT, RATE_LIMIT, BAD_KEY, MODEL_UNAVAILABLE, BLOCKED, EMPTY, MODEL_DOWN, GEN_FAILED) and an error sentence to pass on; nothing is saved and the free shot comes back. Real image model only; there are no stand-in pictures.`, inputSchema: { packId, sourceItemIds: z.array(z.string().max(40)).min(1).max(LIMITS.sourcesMax).optional().describe(`1 to ${LIMITS.sourcesMax} picture ids from this pack: face picture first, then full body, then any extra views.`), sourceItemId: z.string().max(40).optional().describe('One picture id (same as sourceItemIds with one id).'), templateId: z.string().max(41).optional(), templateIds: z.array(z.string().max(41)).max(1).optional().describe('Old form: a list with one template id. Use templateId.'), order: z.string().max(30).optional(), note: z.string().max(LIMITS.noteMax).optional().describe('Your own description or style notes, added on top of the template prompt.'), provider: z.enum(['gemini', 'openrouter']).optional(), quality: z.enum(['medium', 'high']).optional(), requestId }, annotations: WRITE },
      write('make_reference_shots', (a, c) => G.start(who(c), a), (b) => b.runId)],
    ['list_reference_sheets', { title: 'List reference sheets on a pack', description: 'REQUIRED: packId (a pack you can edit). Each sheet with its template, status and shots, newest first.', inputSchema: { packId }, annotations: READ },
      async (a, { caller }) => { reader(caller); return G.listSheets(who(caller), a); }],
    ['get_reference_sheet', { title: 'Check a reference sheet', description: "REQUIRED: packId, sheetId. New sheets (mode one_image) have one shot, 'sheet', with its status (queued, running, ready, kept, discarded, failed, cancelled) and a preview link of the whole sheet when it is ready or kept; panels lists the panels in the picture, left to right and top to bottom. Older sheets (mode panels) list each panel. A failure has errorCode and error (a sentence for the user); nothing from it is saved or counted.", inputSchema: { packId, sheetId: z.string().max(20) }, annotations: READ },
      async (a, { caller }) => { reader(caller); return G.get(who(caller), a); }],
    ['decide_reference_shot', { title: 'Keep, redo or delete a reference shot', description: "REQUIRED: packId, sheetId, shot ('sheet' for new one-picture sheets), decision ('keep' saves the picture to Reference shots with tags for the template and video models; 'redo' makes it again and uses one free shot; 'delete' throws it away).", inputSchema: { packId, sheetId: z.string().max(20), shot: z.string().max(31), decision: z.enum(['keep', 'redo', 'delete']) }, annotations: WRITE },
      write('decide_reference_shot', (a, c) => G.decide(who(c), a))],
    ['keep_all_reference_shots', { title: 'Keep every finished shot on a sheet', description: 'REQUIRED: packId, sheetId. Keeps every shot that is ready (for a one-picture sheet, the sheet itself).', inputSchema: { packId, sheetId: z.string().max(20) }, annotations: WRITE },
      write('keep_all_reference_shots', (a, c) => G.keepAll(who(c), a))],
    ['cancel_reference_sheet', { title: 'Cancel a reference sheet', description: 'REQUIRED: packId, sheetId. Shots not started yet are dropped and their free shots come back. Finished shots stay for you to keep or delete.', inputSchema: { packId, sheetId: z.string().max(20) }, annotations: IDEM },
      write('cancel_reference_sheet', (a, c) => G.cancel(who(c), a))],
    // Old angle tools: aliases until Feb 10, 2027 (60 days), so agents that learned them keep working.
    ['start_angle_sheet', { title: 'Make angle shots (old name)', description: `Old name, kept until Feb 10, 2027: use make_reference_shots. REQUIRED: packId. Optional shots (${DEFAULT_SHOTS.join(', ')}), expressions (${EXPRESSIONS.join(', ')}), sourceItemIds, quality.`, inputSchema: { packId, shots: z.array(z.string().max(30)).max(16).optional(), expressions: z.array(z.string().max(20)).max(7).optional(), sourceItemIds: z.array(z.string().max(40)).max(4).optional(), quality: z.enum(['medium', 'high']).optional(), requestId }, annotations: WRITE },
      write('start_angle_sheet', (a, c) => G.start(who(c), a), (b) => b.sheetId)],
    ['get_angle_sheet', { title: 'Check an angle sheet (old name)', description: 'Old name, kept until Feb 10, 2027: use get_reference_sheet. REQUIRED: packId, sheetId.', inputSchema: { packId, sheetId: z.string().max(20) }, annotations: READ },
      async (a, { caller }) => { reader(caller); return G.get(who(caller), a); }],
    ['decide_angle_shot', { title: 'Keep, regenerate or discard a shot (old name)', description: "Old name, kept until Feb 10, 2027: use decide_reference_shot. REQUIRED: packId, sheetId, shot, decision ('keep', 'regenerate' or 'discard').", inputSchema: { packId, sheetId: z.string().max(20), shot: z.string().max(31), decision: z.enum(['keep', 'regenerate', 'discard']) }, annotations: WRITE },
      write('decide_angle_shot', (a, c) => G.decide(who(c), a))],
    ['cancel_angle_sheet', { title: 'Cancel an angle sheet (old name)', description: 'Old name, kept until Feb 10, 2027: use cancel_reference_sheet. REQUIRED: packId, sheetId.', inputSchema: { packId, sheetId: z.string().max(20) }, annotations: IDEM },
      write('cancel_angle_sheet', (a, c) => G.cancel(who(c), a))],
    ['get_pack_usage', { title: "Today's reference shots left", description: 'No input. How many of the 60 free reference shots are left today (they count against your owner, or you if you have none).', inputSchema: {}, annotations: READ },
      async (_a, { caller }) => { reader(caller); return G.usage(who(caller)); }],
    ['report_pack', { title: 'Report a public pack', description: `REQUIRED: packId, reason (${REPORT_REASONS.join(', ')}); optional note. Three reports hide a pack until AltarWord checks it.`, inputSchema: { packId, reason: z.enum(REPORT_REASONS), note: z.string().max(500).optional() }, annotations: IDEM },
      write('report_pack', (a, c) => P.report(who(c), a))],
  ];
}

const toolsOn = () => packsEnabled();

module.exports = { packsTools, toolsOn };
