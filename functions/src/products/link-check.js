// Link safety at publish (plan: "link safety with safe-fetch"). Every link in a product (external link, media,
// links in the text) is checked with the same rules safe-fetch uses for webhooks, without fetching the page:
// https only, no user name or password in the address, and the host must not be or resolve to a private,
// loopback, link-local or metadata address. A problem is a flag for the reviewer (the product goes to review),
// not a refusal. DNS that cannot be reached (offline emulator) is not a flag; a host that does not exist is.
const dns = require('dns').promises;
const net = require('net');
const { isPublicAddress } = require('../lib/safe-fetch');

const MAX = 15;

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), ms))]);
}

async function checkOne(raw, resolve = dns.lookup) {
  let u;
  try { u = new URL(raw); } catch { return `not a valid link: ${String(raw).slice(0, 80)}`; }
  if (u.protocol !== 'https:') return `not https: ${u.host || raw}`;
  if (u.username || u.password) return `user name or password in link: ${u.host}`;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$|\.localhost$|\.local$|\.internal$/i.test(host)) return `private host: ${host}`;
  if (net.isIP(host)) return isPublicAddress(host) ? null : `private address: ${host}`;
  try {
    const addrs = await withTimeout(resolve(host, { all: true }), 2500);
    const bad = addrs.find((a) => !isPublicAddress(a.address));
    return bad ? `resolves to a private address: ${host}` : null;
  } catch (e) {
    return e && e.code === 'ENOTFOUND' ? `host does not exist: ${host}` : null;
  }
}

async function checkLinks(links, resolve) {
  const list = [...new Set((links || []).filter(Boolean))].slice(0, MAX);
  const out = await Promise.all(list.map((l) => checkOne(l, resolve)));
  return out.filter(Boolean).map((f) => `link: ${f}`);
}

module.exports = { checkLinks, checkOne };
