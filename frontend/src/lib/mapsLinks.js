/**
 * HANDING A POINT TO THE MAP PEOPLE ALREADY USE.
 *
 * Wasta answers "what can I trade with around me". It is not a navigation
 * app and it does not try to be one: turn-by-turn directions, live traffic and
 * a street-level map of the whole country are Google Maps' job, and doing it
 * badly here would be worse than not doing it.
 *
 * So the two are complementary on purpose. Wasta finds the thing — a shop, a
 * stage, a listing, the point someone is looking around — and these builders
 * produce the address that opens it in Google Maps, on any phone, with no API
 * key and no tracking script on our pages. Google Maps' own URL scheme is
 * documented and stable:
 *
 *   search     https://www.google.com/maps/search/?api=1&query=LAT,LNG
 *   directions https://www.google.com/maps/dir/?api=1&destination=LAT,LNG
 *
 * With no origin, directions start from the device's own location, which is
 * what a person means by "take me there".
 *
 * A point we cannot stand behind returns null, so a caller never renders a
 * link that opens the middle of the ocean.
 */

const isPoint = (point) =>
  Boolean(point) &&
  Number.isFinite(Number(point.lat)) &&
  Number.isFinite(Number(point.lng)) &&
  Number(point.lat) !== 0 &&
  Number(point.lng) !== 0;

const pair = (point) => `${Number(point.lat)},${Number(point.lng)}`;

/** Open a point in Google Maps. Null when there is no usable point. */
export function googleMapsSearch(point) {
  if (!isPoint(point)) return null;
  return `https://www.google.com/maps/search/?api=1&query=${pair(point)}`;
}

/** Directions to a point, starting from wherever the device is. */
export function googleMapsDirections(point) {
  if (!isPoint(point)) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${pair(point)}`;
}

/** Great-circle distance in metres between two points. Null without both. */
export function metresBetween(a, b) {
  if (!isPoint(a) || !isPoint(b)) return null;
  const R = 6_371_000;
  const toRad = (deg) => (Number(deg) * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
