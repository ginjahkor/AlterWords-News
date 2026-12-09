// Physical goods: variants with stock, where they ship from and to, weight and condition.
module.exports = {
  kind: 'physical', version: 1, label: 'Physical',
  fields: {
    variants: { type: 'list', max: 10, of: { name: { type: 'string', max: 40, required: true }, options: { type: 'strings', max: 20, each: 40 }, stock: { type: 'int', min: 0, max: 1000000 } } },
    shipsFrom: { type: 'string', max: 80, required: true },
    shipRegions: { type: 'strings', max: 20, each: 60 },
    weightGrams: { type: 'int', min: 0, max: 1000000 },
    condition: { type: 'enum', values: ['new', 'used', 'refurbished'] },
  },
  example: { variants: [{ name: 'Size', options: ['S', 'M', 'L'], stock: 40 }], shipsFrom: 'Abuja, Nigeria', shipRegions: ['Nigeria'], weightGrams: 300, condition: 'new' },
};
