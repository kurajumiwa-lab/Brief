// ─────────────────────────────────────────────────────────────────────────────
// HOW A DISTANCE IS SAID — and how precisely.
//
// The server measures every distance to the point it is willing to show. When
// that point is an area — a business that hides its door, a listing, a call-up,
// a feed card — the number is an "about", and a figure finer than the area
// itself would claim a precision nobody has: "350 m away" beside a ~1 km grid
// square reads as a door.
//
// `approximate` is the server's word for it. Where an endpoint does not send
// the flag, its rows are third-party content by definition and the reader
// passes `true`.
// ─────────────────────────────────────────────────────────────────────────────

const isNumber = (value) =>
  value !== null && value !== undefined && !Number.isNaN(Number(value));

/**
 * "350 m away" · "2.3 km away" · "14 km away" for a point that is exactly
 * where it says. For an area: "under 1 km away" · "about 2.3 km away" · "about
 * 14 km away". Null when there is no distance — a missing one is never
 * invented.
 */
export function distanceAway(km, approximate = false) {
  if (!isNumber(km)) return null;
  const value = Number(km);
  if (approximate) {
    if (value < 1) return "under 1 km away";
    return `about ${value < 10 ? value.toFixed(1) : Math.round(value)} km away`;
  }
  if (value < 1) return `${Math.max(50, Math.round((value * 1000) / 50) * 50)} m away`;
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} km away`;
}

/**
 * The short form for a list row: "0.4 km", or "under 1 km" / "about 2.1 km" /
 * "about 14 km" when the point is an area — the same precision the long form
 * claims, so the two can never disagree on one screen.
 */
export function distanceShort(km, approximate = false) {
  if (!isNumber(km)) return null;
  const value = Number(km);
  if (approximate) {
    if (value < 1) return "under 1 km";
    return `about ${value < 10 ? value.toFixed(1) : Math.round(value)} km`;
  }
  return `${value.toFixed(1)} km`;
}
