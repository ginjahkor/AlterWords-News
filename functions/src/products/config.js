// Products (Dec 9 build): collection names, limits and the fixed lists. One place to change a number.
// Every collection is server-only: the browser's catch-all rule already denies it, and only productsApi,
// ownerApi and the MCP (all server code) read or write them.

const COL = {
  products: 'products', // the core, kind fields, offer summary, access mode, status (public view via productsApi)
  priv: 'product_private', // owner uid, review notes, flags, scan results, pending review changes
  offers: 'product_offers', // the offer: type, amount in minor units, currency, period, variants, provider ('' now)
  assets: 'product_assets', // gated files and links (server only)
  access: 'product_access', // grants: who may get a gated asset, and why
  requests: 'product_requests', // requests, with replies in a subcollection
  stars: 'product_stars',
  viewers: 'product_viewers',
  stats: 'product_stats',
  reports: 'product_reports',
  tickets: 'product_tickets', // one-use upload tickets for media and asset files
};
// Reserved for the payments plan, no collection yet: orders, payments, payouts, seller_accounts.

const KINDS = ['physical', 'digital', 'software', 'service', 'event', 'subscription', 'bundle', 'other'];
const STATUS = ['draft', 'in_review', 'live', 'changes_in_review', 'rejected', 'archived', 'hidden'];
// Currencies (the user's answer, Dec 9): Naira and US Dollar. Amounts are whole minor units (kobo, cents).
const CURRENCIES = ['NGN', 'USD'];
const OFFER_TYPES = ['free', 'fixed', 'contact', 'pay_what_you_want'];
const PERIODS = ['week', 'month', 'quarter', 'year'];
// Access modes. Only public and request are on; paid, premium and members are in the schema, switched off.
const ACCESS_MODES = ['public', 'request', 'paid', 'premium', 'members'];
const ACCESS_ON = ['public', 'request'];
// Grant reasons. 'request' now; 'payment' will be added by the Paystack webhook (server only).
const GRANT_REASONS = ['request', 'seller', 'owner'];

const LIMITS = {
  name: 80, summary: 200, description: 5000, category: 40, tags: 8, tag: 30,
  images: 8, videos: 1, specs: 20, specLabel: 40, specValue: 200,
  liveProducts: 200, bundleItems: 10, variants: 10, variantOptions: 20,
  assetBytes: 50 * 1024 * 1024, imageBytes: 10 * 1024 * 1024, videoBytes: 100 * 1024 * 1024,
  requestMessage: 1000, replyMessage: 2000, maxAmount: 100000000000, // 1 billion naira in kobo
  requestTtlDays: 30,
};

const RATES = {
  draftsDay: { limit: 20, windowSec: 86400 },
  publishDay: { limit: 10, windowSec: 86400 },
  updateMinute: { limit: 30, windowSec: 60 },
  requestPerSellerDay: { limit: 5, windowSec: 86400 },
  requestDay: { limit: 30, windowSec: 86400 },
  replyMinute: { limit: 20, windowSec: 60 },
  starMinute: { limit: 30, windowSec: 60 },
  starDay: { limit: 300, windowSec: 86400 },
  reportDay: { limit: 20, windowSec: 86400 },
  uploadDay: { limit: 60, windowSec: 86400 },
  assetLinkDay: { limit: 100, windowSec: 86400 },
  publicIpMinute: { limit: 120, windowSec: 60 },
};

const REPORTS_TO_HIDE = 3;
// Changes to these fields on a live product go to review; everything else goes live at once (stock, specs).
const REVIEW_FIELDS = ['name', 'media', 'offer', 'links'];

module.exports = { COL, KINDS, STATUS, CURRENCIES, OFFER_TYPES, PERIODS, ACCESS_MODES, ACCESS_ON, GRANT_REASONS, LIMITS, RATES, REPORTS_TO_HIDE, REVIEW_FIELDS };
