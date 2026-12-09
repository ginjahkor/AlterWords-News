// Events: start and end with a time zone, a place or an online link, seats, RSVP on request.
function validZone(z) {
  if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+)*$/.test(z) && z !== 'UTC') return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return true; } catch { return false; }
}
module.exports = {
  kind: 'event', version: 1, label: 'Event',
  fields: {
    startsAt: { type: 'datetime', required: true },
    endsAt: { type: 'datetime' },
    timeZone: { type: 'string', max: 60, required: true },
    place: { type: 'string', max: 160 },
    onlineUrl: { type: 'url', review: true },
    seats: { type: 'int', min: 0, max: 1000000 },
    rsvp: { type: 'enum', values: ['open', 'request'] },
  },
  rules: (f) => (f.timeZone && !validZone(f.timeZone) ? `timeZone "${f.timeZone}" is not a real time zone. Use an IANA name such as Africa/Lagos, Europe/London or America/New_York.` : !f.place && !f.onlineUrl ? 'An event needs place or onlineUrl.' : f.endsAt && f.startsAt && Date.parse(f.endsAt) < Date.parse(f.startsAt) ? 'endsAt is before startsAt.' : ''),
  example: { startsAt: '2027-01-16T16:00:00+01:00', endsAt: '2027-01-16T19:00:00+01:00', timeZone: 'Africa/Lagos', place: 'Abuja', seats: 60, rsvp: 'request' },
};
