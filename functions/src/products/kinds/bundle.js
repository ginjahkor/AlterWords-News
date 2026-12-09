// Bundles: up to 10 of the seller's own published products, checked on the server when it publishes.
module.exports = {
  kind: 'bundle', version: 1, label: 'Bundle',
  fields: {
    items: { type: 'strings', min: 2, max: 10, each: 40, required: true },
  },
  example: { items: ['<productId>', '<productId>'] },
};
