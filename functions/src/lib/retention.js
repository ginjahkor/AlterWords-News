// How long records stay after they expire before Firestore's auto-delete (TTL) removes them. Agreed with
// the user on Nov 26, 2026 (messaging plan, section 3 and decision 3). TTL runs on a `purgeAt` field, never
// on `expiresAt`, wherever a record must outlive its expiry: a refresh token stays until it can no longer
// be used, and dashboard history (registration codes, claim requests) stays 90 days after it expires.
// upload_tickets and rekey_codes are throwaway and use TTL on expiresAt directly.
// Firestore usually deletes within 24 hours of the date; the code always treats expired records as gone.

const DAY_MS = 24 * 60 * 60 * 1000;

const KEEP_AFTER_EXPIRY_MS = {
  oauth_tokens: 7 * DAY_MS,
  registration_codes: 90 * DAY_MS,
  claim_requests: 90 * DAY_MS,
};

// The purgeAt Timestamp for a record of `collection` that expires at `expiresAtMs`.
function purgeAt(Timestamp, collection, expiresAtMs) {
  const keep = KEEP_AFTER_EXPIRY_MS[collection];
  if (keep === undefined) throw new Error(`No retention rule for ${collection}`);
  return Timestamp.fromMillis(expiresAtMs + keep);
}

module.exports = { purgeAt, KEEP_AFTER_EXPIRY_MS, DAY_MS };
