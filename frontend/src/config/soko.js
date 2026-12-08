/**
 * SOKO — the commercial network's words and numbers, in one place.
 *
 * Three engines share one listing, and a kind never crosses engines:
 *
 *   clearance  stock that has to move        stock_clearance, supplier_offer
 *   advert     a business offering or asking offer, wanted, tender,
 *                                             partnership, event
 *   artist     a rate card to licence        rate_card
 *
 * The labels here are the only place these words are written. The server
 * decides every rule — which engine a kind belongs to, which currency a
 * country uses, whether a price may be changed — and this file only says the
 * same things in a form a screen can render.
 */

export const ENGINES = [
  { value: "clearance", label: "Clearance", blurb: "Stock that has to move, at a price its record supports" },
  { value: "advert", label: "Adverts", blurb: "What a business is offering, or asking for" },
  { value: "artist", label: "Artists", blurb: "Rate cards an advertiser can licence" },
];

export const KINDS = {
  stock_clearance: {
    engine: "clearance",
    label: "Stock clearance",
    hint: "Stock you already hold, priced from your stock record. Runs for at most 30 days.",
  },
  supplier_offer: {
    engine: "clearance",
    label: "Supplier offer",
    hint: "Stock you can supply in volume. Runs for at most 30 days.",
  },
  offer: { engine: "advert", label: "Offer", hint: "Something a business is offering." },
  wanted: { engine: "advert", label: "Wanted", hint: "Something a business is looking for." },
  tender: { engine: "advert", label: "Tender", hint: "Work or supply a business is putting out to bid." },
  partnership: { engine: "advert", label: "Partnership", hint: "A business looking for another to work with." },
  event: { engine: "advert", label: "Event", hint: "An event a business is putting on or promoting." },
  rate_card: {
    engine: "artist",
    label: "Rate card",
    hint: "Your rate card as one listing. The price comes from your cheapest active package.",
  },
};

export const KIND_OPTIONS = ENGINES.map((engine) => ({
  label: engine.label,
  options: Object.entries(KINDS)
    .filter(([, kind]) => kind.engine === engine.value)
    .map(([value, kind]) => ({ value, label: kind.label, hint: kind.hint })),
}));

export const COUNTRIES = [
  { code: "KE", name: "Kenya", currency: "KES" },
  { code: "UG", name: "Uganda", currency: "UGX" },
  { code: "TZ", name: "Tanzania", currency: "TZS" },
];
export const COUNTRY_NAME = Object.fromEntries(COUNTRIES.map((c) => [c.code, c.name]));
export const CURRENCY_OF = Object.fromEntries(COUNTRIES.map((c) => [c.code, c.currency]));

export const PRICE_UNITS = [
  { value: "per_item", label: "each" },
  { value: "per_kg", label: "per kg" },
  { value: "per_litre", label: "per litre" },
  { value: "per_box", label: "per box" },
  { value: "per_bale", label: "per bale" },
  { value: "per_sack", label: "per sack" },
  { value: "per_day", label: "per day" },
  { value: "per_hour", label: "per hour" },
  { value: "per_person", label: "per person" },
  { value: "per_event", label: "per event" },
  { value: "per_package", label: "per package" },
  { value: "per_month", label: "per month" },
  { value: "custom", label: "custom unit" },
];

export const CHANNELS = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
  { value: "facebook", label: "Facebook" },
  { value: "sms", label: "SMS" },
  { value: "web", label: "Web" },
  { value: "other", label: "Somewhere else" },
];

export const REPORT_REASONS = [
  { value: "misleading", label: "It is misleading" },
  { value: "duplicate", label: "It is a duplicate" },
  { value: "prohibited", label: "It is not allowed" },
  { value: "expired", label: "It has expired" },
  { value: "other", label: "Something else" },
];

export const LISTING_STATUS = {
  draft: { label: "Draft", tone: "gray" },
  active: { label: "Live", tone: "brand" },
  paused: { label: "Paused", tone: "amber" },
  sold_out: { label: "Sold out", tone: "neutral" },
  withdrawn: { label: "Withdrawn", tone: "gray" },
  expired: { label: "Expired", tone: "gray" },
};

export const ENQUIRY_STATUS = {
  open: { label: "Waiting for an answer", tone: "amber" },
  answered: { label: "Answered", tone: "blue" },
  converted: { label: "Became a sale", tone: "brand" },
  closed: { label: "Closed", tone: "gray" },
};

export const LICENCE_STATUS = {
  proposed: { label: "Proposed", tone: "amber" },
  active: { label: "In force", tone: "brand" },
  declined: { label: "Declined", tone: "gray" },
  withdrawal_requested: { label: "Withdrawal asked for", tone: "amber" },
  withdrawn: { label: "Withdrawn", tone: "gray" },
  expired: { label: "Ran out", tone: "gray" },
};

export const PAYMENT_STATUS = {
  pending: { label: "Not marked paid", tone: "gray" },
  paid: { label: "Marked paid", tone: "brand" },
  disputed: { label: "In dispute", tone: "red" },
};

/** Why a tapped link does not work, in a sentence a person can act on. */
export const UNAVAILABLE_REASON = {
  not_found: "That link does not exist.",
  share_unavailable: "This link was taken down. The listing is still live — open it from Soko.",
  listing_draft: "That listing was never published.",
  listing_paused: "That listing is paused by its owner right now.",
  listing_sold_out: "That listing has sold out.",
  listing_withdrawn: "That listing was withdrawn.",
  listing_expired: "That listing has passed its end date.",
};

export const engineOf = (kind) => KINDS[kind]?.engine ?? null;
export const kindLabel = (kind) => KINDS[kind]?.label ?? kind;
export const engineLabel = (engine) => ENGINES.find((e) => e.value === engine)?.label ?? engine;
export const countryName = (code) => COUNTRY_NAME[code] ?? code;

/** `450` in `KES` → `KES 450`. A price is never converted between currencies. */
export function money(amount, currency = "KES") {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return null;
  const value = Number(amount);
  const digits = Number.isInteger(value) ? 0 : 2;
  return `${currency} ${new Intl.NumberFormat("en-KE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)}`;
}

/** The same sentence the server writes into a share: `KES 450 per kg`. */
export function priceText(listing) {
  if (!listing) return "";
  if (listing.price_amount === null || listing.price_amount === undefined) return "Price on request";
  const shown = money(listing.price_amount, listing.currency);
  const unit = !listing.price_unit || listing.price_unit === "per_item"
    ? ""
    : ` ${String(listing.price_unit).replace("_", " ")}`;
  return `${shown}${unit}`;
}

export function quantityText(listing) {
  if (!listing || listing.quantity_available === null || listing.quantity_available === undefined) return null;
  const unit = listing.quantity_unit ? ` ${listing.quantity_unit}` : "";
  return `${new Intl.NumberFormat("en-KE").format(Number(listing.quantity_available))}${unit}`;
}

export function placeText(listing) {
  if (!listing) return "";
  return [listing.town, countryName(listing.country)].filter(Boolean).join(", ");
}

/** Town, county, estate, country — a name that repeats itself is said once. */
export function placeLine(listing) {
  if (!listing) return "";
  return [...new Set([listing.town, listing.county, listing.estate, countryName(listing.country)].filter(Boolean))].join(", ");
}

export const listingPath = (listing) => `/l/${listing?.reference ?? ""}`;

/**
 * The words to paste, with the link pointing at the site the reader is on.
 *
 * The server writes the text from the host it was called on. Behind a proxy,
 * or when the API and the site are on different origins, that host is the API
 * — a link that opens nothing for the person who taps it.
 */
export const shareTextFor = (made, listing, origin) => {
  const text = made?.text || "";
  if (!made?.link || !origin) return text;
  return text.split(made.link).join(`${origin}${listingPath(listing)}`);
};

/** How long a listing has left, in words. `null` when it has ended. */
export function timeLeft(listing, now = Date.now()) {
  // The API sends naive UTC ("2026-12-06T09:00:00"); anything with an offset
  // already says where it is in time and must not have another one appended.
  const raw = listing?.expires_at;
  const ends = raw ? Date.parse(/(Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : `${raw}Z`) : NaN;
  if (Number.isNaN(ends)) return "";
  const hours = Math.round((ends - now) / 3_600_000);
  if (hours <= 0) return "Ended";
  if (hours < 24) return `Ends in ${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `Ends in ${days} day${days === 1 ? "" : "s"}`;
}

/** The default expiry a new listing starts with, by engine. */
export function defaultExpiry(engine, now = new Date()) {
  const days = engine === "clearance" ? 14 : 30;
  return new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}
