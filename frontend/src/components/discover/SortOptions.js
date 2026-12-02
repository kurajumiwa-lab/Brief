/**
 * HOW RESULTS ARE ORDERED.
 *
 * Sorting is an ordering of the page already fetched — never a second
 * request and never a promise the server cannot keep. "Popular" is the feed's
 * own relevance order (proximity, timing, recency, real engagement), which is
 * not paid placement and is not a view count.
 *
 * Items without a price stay at the end of a price sort rather than being
 * treated as free, and "Newest first" reads the record's own timestamp.
 */
export const SORT_OPTIONS = [
  { value: "popular", label: "Most popular" },
  { value: "closest", label: "Closest to me" },
  { value: "price_low", label: "Lowest price" },
  { value: "price_high", label: "Highest price" },
  { value: "newest", label: "Newest listings" },
  // "Highest rated" is deliberately absent: there is no buyer rating in the
  // data model, so a sort by rating would be a sort by nothing. It is listed
  // in TRUST_GAPS (components/trust/TrustBadges) and arrives when ratings do.
];
