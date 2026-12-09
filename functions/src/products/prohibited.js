// The prohibited-items hook. The user's decision (Dec 9): nothing is restricted for now, so the list is empty and
// this check passes everything. A list can be switched on later in one setting (PRODUCTS_PROHIBITED, comma
// separated) without changing code. get_product_kinds shows agents the current list.
const { fail } = require('../lib/http');
const { productsProhibited } = require('../lib/settings');

function list() {
  return productsProhibited();
}

function matches(text) {
  const t = String(text || '').toLowerCase();
  return list().filter((w) => t.includes(w));
}

function check(text) {
  const hit = matches(text);
  if (hit.length) fail(400, `This product is on AltarWord's prohibited list (${hit.join(', ')}). It cannot be listed.`, { code: 'PROHIBITED', field: 'product' });
}

module.exports = { list, matches, check };
