// The facts block on a product page, one layout per kind, from the kind's template fields.
import { esc, formatDateTime } from '../owner/owner-ui.js?v=1';
import { safeLinkUrl } from '../shared/safe-url.js?v=20';

const row = (label, value) => (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length) ? '' : `<div class="pr-fact"><dt>${esc(label)}</dt><dd>${value}</dd></div>`);
const txt = (v) => (v == null ? '' : esc(String(v)));
const list = (a) => (Array.isArray(a) && a.length ? `<ul class="pr-inc">${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
const chips = (a) => (Array.isArray(a) && a.length ? a.map((x) => `<span class="pr-tag">${esc(x)}</span>`).join(' ') : '');
const link = (u, label) => { const s = safeLinkUrl(u || ''); return s ? `<a href="${esc(s)}" target="_blank" rel="noopener noreferrer nofollow">${esc(label || new URL(s).host)}</a>` : ''; };

const LAYOUT = {
  physical: (f) => [
    row('Options', (f.variants || []).map((v) => `${esc(v.name)}: ${(v.options || []).map(esc).join(', ')}${v.stock != null ? ` <span class="pr-stock">${v.stock > 0 ? `${v.stock} in stock` : 'Out of stock'}</span>` : ''}`).join('<br>')),
    row('Ships from', txt(f.shipsFrom)), row('Ships to', chips(f.shipRegions)),
    row('Weight', f.weightGrams ? `${f.weightGrams >= 1000 ? `${f.weightGrams / 1000} kg` : `${f.weightGrams} g`}` : ''), row('Condition', txt(f.condition)),
  ],
  digital: (f) => [row('Format', txt(f.format)), row('Version', txt(f.version)), row('Size', txt(f.sizeLabel)), row('License', txt(f.license))],
  software: (f) => [row('Platforms', chips(f.platforms)), row('Version', txt(f.version)), row('Live', link(f.liveUrl)), row('Demo', link(f.demoUrl)), row('Docs', link(f.docsUrl))],
  service: (f) => [row('Includes', list(f.includes)), row('Turnaround', txt(f.turnaround)), row('Where', f.remote ? `Remote${f.location ? ` or ${esc(f.location)}` : ''}` : txt(f.location)), row('Availability', txt(f.availability))],
  event: (f) => [row('Starts', esc(eventTime(f.startsAt, f.timeZone))), row('Ends', f.endsAt ? esc(eventTime(f.endsAt, f.timeZone)) : ''), row('Time zone', txt(f.timeZone)), row('Place', txt(f.place)), row('Online', link(f.onlineUrl)), row('Seats', f.seats != null ? txt(f.seats) : ''), row('RSVP', f.rsvp === 'request' ? 'Send a request' : f.rsvp ? 'Open' : '')],
  subscription: (f) => [row('Billed every', txt(f.period)), row('Each period', list(f.includes)), row('Cancel', txt(f.cancelTerms))],
  bundle: () => [],
  other: () => [],
};

// An event's time in the event's own time zone (a viewer abroad still sees the hour on the ground).
function eventTime(iso, tz) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz || undefined, timeZoneName: 'short' }); } catch { return formatDateTime(iso); }
}

export function factsHTML(p) {
  const rows = (LAYOUT[p.kind] || LAYOUT.other)(p.fields || {}).filter(Boolean);
  const specs = (p.specs || []).map((s) => row(s.label, esc(s.value)));
  const all = rows.concat(specs).join('');
  return all ? `<dl class="pr-facts">${all}</dl>` : '';
}
