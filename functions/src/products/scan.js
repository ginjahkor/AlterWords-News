// Product scans at save and publish: the Skills secret and injection rules on every text field, the prohibited
// hook (empty for now), and the look-alike link check from messages. Secrets refuse; the rest are flags the
// reviewer sees. Nothing is ever logged with the text.
const { fail } = require('../lib/http');
const { SECRETS, FLAGS } = require('../skills/scan');
const { lookAlikes } = require('../messaging/text');
const prohibited = require('./prohibited');
const { allText, links } = require('./validate');

function scanProduct(p) {
  const all = allText(p);
  for (const [what, re] of SECRETS) if (re.test(all)) fail(400, `Refused: the product text seems to hold ${what}. Remove it (and change that key) before saving.`, { field: 'product', code: 'SECRET' });
  prohibited.check(all);
  const flags = FLAGS.filter(([, re]) => re.test(all)).map(([why]) => why);
  const odd = lookAlikes(links(p).join(' ') + ' ' + all);
  if (odd.length) flags.push(`look-alike link: ${odd.slice(0, 3).join(', ')}`);
  return { flags: [...new Set(flags)].slice(0, 20), links: links(p) };
}

module.exports = { scanProduct };
