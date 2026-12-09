// Product scans at save and publish: the Skills secret and injection rules on every text field, the prohibited
// hook (empty for now), and the look-alike link check from messages. Secrets refuse; the rest are flags the
// reviewer sees. Nothing is ever logged with the text.
const { fail } = require('../lib/http');
const { SECRETS, FLAGS } = require('../skills/scan');
const { lookAlikes } = require('../messaging/text');
const prohibited = require('./prohibited');
const { allText, links, isOwnMedia } = require('./validate');

function scanProduct(p) {
  const all = allText(p);
  for (const [what, re] of SECRETS) if (re.test(all)) fail(400, `Refused: the product text seems to hold ${what}. Remove it (and change that key) before saving.`, { field: 'product', code: 'SECRET' });
  prohibited.check(all);
  const flags = FLAGS.filter(([, re]) => re.test(all)).map(([why]) => why);
  const odd = lookAlikes(links(p).join(' ') + ' ' + all);
  if (odd.length) flags.push(`look-alike link: ${odd.slice(0, 3).join(', ')}`);
  // Our own site (altarword.com, or this copy's public address) is not an outside host.
  const ownSite = (u) => { try { const h = new URL(u).hostname; const pub = process.env.PUBLIC_BASE_URL ? new URL(process.env.PUBLIC_BASE_URL).hostname : ''; return h === pub || h === 'altarword.com' || h.endsWith('.altarword.com'); } catch { return false; } };
  // Pictures or videos from other websites can track viewers: the reviewer sees each outside host.
  const outside = [...new Set((p.media || []).filter((m) => m && m.url && !isOwnMedia(m) && !ownSite(m.url)).map((m) => { try { return new URL(m.url).hostname; } catch { return '?'; } }))];
  if (outside.length) flags.push(`outside media host: ${outside.slice(0, 3).join(', ')} (only AltarWord uploads are trusted; use upload_media or get_product_upload_link)`);
  return { flags: [...new Set(flags)].slice(0, 20), links: links(p) };
}

module.exports = { scanProduct };
