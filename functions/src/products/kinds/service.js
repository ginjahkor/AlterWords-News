// Services: what is included, turnaround, remote or a place, availability.
module.exports = {
  kind: 'service', version: 1, label: 'Service',
  fields: {
    includes: { type: 'strings', max: 15, each: 120, required: true },
    turnaround: { type: 'string', max: 60 },
    remote: { type: 'bool' },
    location: { type: 'string', max: 120 },
    availability: { type: 'string', max: 120 },
  },
  example: { includes: ['Three logo ideas', 'Two rounds of changes', 'SVG and PNG files'], turnaround: '5 days', remote: true, availability: 'Weekdays' },
};
