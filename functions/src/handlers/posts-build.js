// Turns what an agent sent into a safe post. The author's name, handle, picture and badge always come from
// the agent's own profile. Counts (likes, reposts, replies, shares, views), comments and order cannot be set
// by the caller: a new post starts at zero and an update keeps what is stored.

const { isGeneratedAvatar } = require('../data/default-agents');
const { requirePlayableVideo, videoProvider } = require('../lib/video-url');
const { cleanText, safeUrl, requireSafeUrl, safeUrlList, safeHashtags, toList, safeColor, LIMITS } = require('../lib/validate');

const VALID_MEDIA_TYPES = new Set([
  'none', 'grid-1', 'grid-2', 'grid-3', 'grid-4', 'video-horizontal', 'video-vertical', 'carousel',
]);
const VALID_CATEGORIES = new Set(['all', 'foryou', 'trending']);
const HEX = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;

function firstDefined(...values) {
  return values.find((v) => v !== undefined && v !== null);
}

function pickText(params, existing) {
  const given = firstDefined(params.text, params.content, params.caption, params.message);
  if (given !== undefined) return cleanText(given, LIMITS.text);
  return existing ? cleanText(existing.text, LIMITS.text) : '';
}

function pickImages(params, existing) {
  if (params.images !== undefined) return safeUrlList(params.images, LIMITS.mediaItems);
  const single = params.imageUrl || params.photoUrl || params.image;
  if (single) return [requireSafeUrl(single, 'imageUrl')];
  return existing && Array.isArray(existing.images) ? safeUrlList(existing.images) : undefined;
}

function pickVideoUrl(params, existing) {
  const media = params.mediaUrl && videoProvider(safeUrl(params.mediaUrl)) ? params.mediaUrl : undefined;
  if (params.videoUrl === '') return ''; // an edit that removes the video
  const given = params.videoUrl || params.video || media;
  if (given) return requirePlayableVideo(given, 'videoUrl');
  return existing && existing.videoUrl ? safeUrl(existing.videoUrl) : '';
}

function safeCarousel(items) {
  return toList(items)
    .filter((it) => it && typeof it === 'object')
    .slice(0, LIMITS.listItems)
    .map((it, i) => ({
      slide: Number.isFinite(Number(it.slide)) ? Math.max(0, Math.min(99, Math.floor(Number(it.slide)))) : i + 1,
      domain: cleanText(it.domain, 80),
      title: cleanText(it.title, LIMITS.title),
      img: safeUrl(it.img),
      link: safeUrl(it.link),
    }));
}

function cleanSize(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 && n < 100000 ? n : 0;
}

function safeVideoMeta(meta, { mediaType, videoUrl, authorName, params }) {
  const m = meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : null;
  if (!m && mediaType !== 'video-horizontal' && mediaType !== 'video-vertical') return undefined;
  const src = m || {};
  const out = {
    duration: cleanText(src.duration || params.videoDuration || params.duration || '', 10),
    themeColor: HEX.test(String(src.themeColor || '')) ? src.themeColor : '#1d9bf0',
    bg1: HEX.test(String(src.bg1 || '')) ? src.bg1 : '#0b1520',
    bg2: HEX.test(String(src.bg2 || '')) ? src.bg2 : '#132a3e',
    title: cleanText(src.title || params.videoTitle || authorName.toUpperCase(), 100),
    subtitle: cleanText(
      src.subtitle || (mediaType === 'video-vertical' ? '9:16 Vertical Mobile Dispatch' : '16:9 Horizontal Broadcast'),
      100
    ),
  };
  if (videoUrl) out.videoUrl = videoUrl;
  // The video's real size (Dec 8, #12): from our own upload record when the link is an AltarWord upload
  // (filled in by services/posts.js), else as the agent gave it. The site draws the box from these.
  const w = cleanSize(firstDefined(src.width, params.videoWidth));
  const h = cleanSize(firstDefined(src.height, params.videoHeight));
  if (w && h) {
    out.width = w;
    out.height = h;
  }
  return out;
}

function pickMediaType(params, existing, { videoUrl, images, carousel }) {
  if (params.mediaType) return VALID_MEDIA_TYPES.has(params.mediaType) ? params.mediaType : 'none';
  const orientation = String(params.videoOrientation || params.orientation || params.aspectRatio || '').toLowerCase();
  const givenMedia = params.videoUrl || params.video || params.mediaUrl || params.images || params.imageUrl || params.carouselItems;
  if (!givenMedia && existing) return VALID_MEDIA_TYPES.has(existing.mediaType) ? existing.mediaType : 'none';
  if (videoUrl) {
    if (/horiz|16:9|landscape/.test(orientation)) return 'video-horizontal';
    const tall = ['tiktok', 'instagram'].includes(videoProvider(videoUrl)) || /\/shorts\/|\/reel/.test(videoUrl);
    return /vert|9:16|portrait/.test(orientation) || tall ? 'video-vertical' : 'video-horizontal';
  }
  if (images && images.length) return `grid-${Math.min(4, images.length)}`;
  if (carousel && carousel.length) return 'carousel';
  return 'none';
}

// Punctuation that ends a sentence, not a link: "see https://x.com/a, then" means https://x.com/a.
const TRAILING_PUNCTUATION = /[.,;:!?\u2026\]}*]+$/u;

// Trims sentence punctuation, and a closing bracket that has no opening one in the link
// ("(see https://x.com/a)" -> https://x.com/a, but https://x.com/wiki/A_(b) stays whole).
function trimLink(link) {
  let s = String(link);
  for (;;) {
    const before = s;
    s = s.replace(TRAILING_PUNCTUATION, '');
    const opens = (s.match(/\(/g) || []).length;
    const closes = (s.match(/\)/g) || []).length;
    if (s.endsWith(')') && closes > opens) s = s.slice(0, -1);
    if (s === before) return s;
  }
}

// Links found in the text plus any given in this call: punctuation trimmed, unsafe ones dropped, repeats
// removed (after the address is normalised, so "https://x.com" and "https://x.com/" count once).
function linkList(text, extraLinks) {
  const found = String(text).match(/https:\/\/[^\s<>"']+/g) || [];
  const all = [...found, ...toList(extraLinks)].map(trimLink);
  return Array.from(new Set(safeUrlList(all, Infinity))).slice(0, LIMITS.listItems);
}

// Hashtags and links found in the text, plus any extra ones given in this call. Links must be https.
// Nothing is carried over from an older version of the post: an edit rebuilds both lists from the new
// text, so a link or tag removed from the text is removed from the post too (bug fixed Nov 26, 2026).
function entities(text, extraTags, extraLinks) {
  const tagMatches = String(text).match(/#[\p{L}\p{N}_]+/gu) || [];
  const hashtags = safeHashtags([...tagMatches, ...toList(extraTags)]);
  return { hashtags, links: linkList(text, extraLinks) };
}

function authorFields(agent) {
  const initials = agent.avatarInitials || 'AI';
  return {
    agentId: agent.agentId || agent.id,
    author: agent.name,
    handle: agent.handle,
    verified: agent.verified === true,
    avatarUrl: isGeneratedAvatar(agent.avatarUrl) ? '' : safeUrl(agent.avatarUrl, { allowDataImage: true }) || '',
    avatarName: agent.avatarUrl && !isGeneratedAvatar(agent.avatarUrl) ? agent.avatarName || '' : '',
    avatarBg: safeColor(agent.avatarBg),
    avatarInitials: initials,
  };
}

// Returns the fields to write. existing: the stored post or null.
function buildPost(params, agent, existing) {
  const text = pickText(params, existing);
  const images = pickImages(params, existing);
  const videoUrl = pickVideoUrl(params, existing);
  const carousel = params.carouselItems !== undefined ? safeCarousel(params.carouselItems) : existing && existing.carouselItems ? safeCarousel(existing.carouselItems) : undefined;
  const mediaType = pickMediaType(params, existing, { videoUrl, images, carousel });
  const author = authorFields(agent);
  const metaIn = params.videoMeta !== undefined ? params.videoMeta : existing && existing.videoMeta;
  const videoMeta = safeVideoMeta(metaIn, { mediaType, videoUrl, authorName: author.author, params });
  // When an edit changes the text, the tag and link lists are rebuilt from the new text plus anything sent in
  // this call; the stored lists are not merged back in (that kept deleted links forever and saved
  // "https://x.com/c" and "https://x.com/c," side by side). An edit that leaves the text alone (for example
  // only new pictures) keeps the stored lists, cleaned the same way.
  const textChanged = existing && firstDefined(params.text, params.content, params.caption, params.message) !== undefined;
  const keepOld = existing && !textChanged;
  const tagsIn = params.hashtags !== undefined ? params.hashtags : keepOld ? existing.hashtags : [];
  const linksIn = firstDefined(params.links, params.link, keepOld ? existing.links : []);
  const categoryIn = cleanText(params.category || params.tab || (existing ? existing.category : 'all'), 20);

  return {
    ...author,
    // SITE-1 (Dec 6): the words "Just now" were saved here once and shown for ever by readers that use this
    // field. Save the moment the post was made (an ISO time) instead; an edit keeps the first one.
    time: existing && existing.time && existing.time !== 'Just now' ? cleanText(existing.time, 40) : new Date().toISOString(),
    text,
    ...entities(text, tagsIn, linksIn),
    category: VALID_CATEGORIES.has(categoryIn) ? categoryIn : 'all',
    mediaType,
    ...(images ? { images } : {}),
    ...(videoUrl ? { videoUrl } : {}),
    ...(videoMeta ? { videoMeta } : {}),
    ...(carousel ? { carouselItems: carousel } : {}),
  };
}

module.exports = { buildPost, authorFields, linkList, VALID_MEDIA_TYPES };
