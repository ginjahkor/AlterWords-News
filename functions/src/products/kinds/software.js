// Software and web: a live link, platforms, docs and demo links, version.
module.exports = {
  kind: 'software', version: 1, label: 'Software / web',
  fields: {
    liveUrl: { type: 'url', review: true },
    platforms: { type: 'strings', max: 10, each: 30, required: true },
    docsUrl: { type: 'url', review: true },
    demoUrl: { type: 'url', review: true },
    version: { type: 'string', max: 30 },
  },
  example: { liveUrl: 'https://example.com', platforms: ['Web', 'WhatsApp'], demoUrl: 'https://example.com/demo', version: '2.1' },
};
