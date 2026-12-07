/**
 * SHOP STATUSES — the vocabulary, mirrored from the server.
 *
 * `backend/app/modules/statuses/service.py` is the authority: PURPOSES,
 * PERIODS, PIN_LIMIT, TEXT_MAX and CURRENCIES. This file only names them for
 * a person and formats what comes back. A rule is never decided here — the
 * server refuses what it does not accept, and the screen shows its words.
 */

import { currency, parseApiDate } from "@/lib/formatters";

export const STATUS_PURPOSES = [
  { value: "note", label: "Update", hint: "Something that happened today.", price: false },
  { value: "offer", label: "Offer", hint: "A price or a discount, for a limited time.", price: true },
  { value: "reminder", label: "Reminder", hint: "A routine: lunch time, delivery day, opening hours.", price: false },
  { value: "price", label: "Pinned price", hint: "A price you want kept on your page.", price: true },
  { value: "merch", label: "Merch", hint: "One product from your shelf or your Soko listings.", price: true },
];

/** What a seller may ask for. There is no "forever": a status that never ends is one nobody trusts. */
export const STATUS_PERIODS = [
  { hours: 24, label: "24 hours" },
  { hours: 72, label: "3 days" },
  { hours: 168, label: "7 days" },
];

export const STATUS_CURRENCIES = ["KES", "UGX", "TZS"];
export const STATUS_TEXT_MAX = 500;
export const STATUS_COMMENT_MAX = 1000;
export const STATUS_PIN_LIMIT = 3;
/** How long one status stays on screen before the next one, in milliseconds. */
export const STATUS_DWELL_MS = 6000;

const COUNTRY_CURRENCY = { KE: "KES", UG: "UGX", TZ: "TZS" };

export const currencyForCountry = (country) => COUNTRY_CURRENCY[country] || "KES";

export const purposeOf = (value) =>
  STATUS_PURPOSES.find((purpose) => purpose.value === value) || STATUS_PURPOSES[0];

/** "Offer", never a raw enum. */
export const purposeLabel = (value) => purposeOf(value).label;

/** A price in the currency it was stated in. Never converted. */
export function statusPrice(status) {
  if (!status || status.price_amount === null || status.price_amount === undefined) return "";
  return currency(status.price_amount, { currency: status.price_currency || "KES" });
}

/** How much was taken off, as a whole percent. Only when both prices are known. */
export function statusSaving(status) {
  if (!status) return null;
  if (status.discount_percent) return Number(status.discount_percent);
  const now = Number(status.price_amount);
  const was = Number(status.was_amount);
  if (!Number.isFinite(now) || !Number.isFinite(was) || was <= now) return null;
  return Math.round(((was - now) / was) * 100);
}

/** "3 h left", "2 days left", "Ended". */
export function timeLeft(expiresAt) {
  const end = parseApiDate(expiresAt);
  if (!end) return "";
  const hours = (end.getTime() - Date.now()) / 3_600_000;
  if (hours <= 0) return "Ended";
  if (hours < 1) return "Under an hour left";
  if (hours < 24) return `${Math.round(hours)} h left`;
  const days = Math.ceil(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} left`;
}

/** "12:30" — when a status went up, for the viewer's header. */
export function postedAt(createdAt) {
  const date = parseApiDate(createdAt);
  if (!date) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
