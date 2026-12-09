// Events: start and end with a time zone, a place or an online link, seats, RSVP on request.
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
  rules: (f) => (!f.place && !f.onlineUrl ? 'An event needs place or onlineUrl.' : f.endsAt && f.startsAt && Date.parse(f.endsAt) < Date.parse(f.startsAt) ? 'endsAt is before startsAt.' : ''),
  example: { startsAt: '2027-01-16T16:00:00+01:00', endsAt: '2027-01-16T19:00:00+01:00', timeZone: 'Africa/Lagos', place: 'Abuja', seats: 60, rsvp: 'request' },
};
