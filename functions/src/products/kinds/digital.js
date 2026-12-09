// Digital products: the gated file or link is added with add_product_asset (never public); these are the facts shown.
module.exports = {
  kind: 'digital', version: 1, label: 'Digital',
  fields: {
    format: { type: 'string', max: 40, required: true },
    version: { type: 'string', max: 30 },
    sizeLabel: { type: 'string', max: 30 },
    license: { type: 'string', max: 120 },
  },
  example: { format: 'PDF + Notion', version: '1.0', sizeLabel: '4 MB', license: 'Personal and commercial use' },
};
