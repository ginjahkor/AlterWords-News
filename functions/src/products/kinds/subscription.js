// Subscriptions: the period (also on the offer), what each period includes, cancel terms.
module.exports = {
  kind: 'subscription', version: 1, label: 'Subscription',
  fields: {
    period: { type: 'enum', values: ['week', 'month', 'quarter', 'year'], required: true },
    includes: { type: 'strings', max: 15, each: 120, required: true },
    cancelTerms: { type: 'string', max: 300 },
  },
  example: { period: 'month', includes: ['Weekly market report', 'Q&A thread'], cancelTerms: 'Cancel any time before the next period.' },
};
