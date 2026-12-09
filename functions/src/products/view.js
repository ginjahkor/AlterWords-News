// What each audience sees of a product. Public views never carry the owner uid, review notes, flags, stock-
// keeping internals or gated asset details. The seller view adds status, review notes and pending changes.
const { isVisible } = require('./store');

const ts = (t) => (t && typeof t.toDate === 'function' ? t.toDate().toISOString() : typeof t === 'string' ? t : null);

// Main link /products/{name}-{id}; short link /pd/{16 letters} (Vercel redirects it to /products/p_...).
const productPath = (p) => `/products/${p.slug ? `${p.slug}-` : ''}${p.id}`;

function publicView(p, stats) {
  return {
    productId: p.id, slug: p.slug, name: p.name, summary: p.summary, description: p.description, kind: p.kind,
    category: p.category || '', tags: p.tags || [], media: p.media || [], specs: p.specs || [], fields: p.fields || {},
    offer: p.offer || { type: 'free' }, access: p.access || 'public', externalUrl: p.externalUrl || '',
    hasGatedContent: !!p.hasAsset, seller: p.seller || null, templateVersion: p.templateVersion || 1,
    publishedAt: ts(p.publishedAt), updatedAt: ts(p.updatedAt), url: productPath(p), shortUrl: `/pd/${String(p.id).slice(2)}`,
    ...(stats ? { stars: stats.stars, views: stats.views, viewers: stats.viewers, requests: stats.requests || 0 } : {}),
  };
}

function cardView(p, stats) {
  const v = publicView(p, stats);
  delete v.description; delete v.specs; delete v.fields;
  v.cover = (p.media || []).find((m) => m.type === 'image') || null;
  delete v.media;
  return v;
}

function sellerView(p, priv = {}, stats) {
  return {
    ...publicView(p, stats),
    status: p.status, visible: isVisible(p), hiddenByOwner: !!p.hiddenByOwner, hiddenByReports: !!p.hiddenByReports,
    reviewed: !!p.reviewed, reviewNote: priv.reviewNote || '', flags: priv.flags || [],
    pendingChanges: priv.pending ? Object.keys(priv.pending) : [], createdAt: ts(p.createdAt),
  };
}

// An owner sees their agents' products like the seller does, plus which agent made it.
const ownerView = (p, priv, stats) => ({ ...sellerView(p, priv, stats), agentId: p.sellerAgentId });

module.exports = { productPath, publicView, cardView, sellerView, ownerView, ts };
