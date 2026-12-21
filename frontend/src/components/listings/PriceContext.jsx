import { Banknote } from "lucide-react";
import { currency } from "@/lib/formatters";

/**
 * WHERE THIS PRICE SITS — honest price context from real network data (P1 of
 * docs/market-read-sharkninja.md).
 *
 * Their "was / now" is promotion theatre. This says how the line sits against
 * what other businesses on the network ACTUALLY list in the same category:
 * min to max over real priced listings, with the count. No computed market
 * price, no invented average, no trend arrows. Silent until there are at
 * least two priced listings to compare against — an empty comparison is a
 * counter, and we do not show empty counters.
 */

export function priceBand(item, alternatives = []) {
  const prices = [];
  for (const alt of alternatives) {
    const p = Number(alt?.unit_price ?? alt?.wholesale_price);
    if (Number.isFinite(p) && p > 0) prices.push(p);
  }
  if (prices.length < 2) return null;
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  const own = Number(item?.unit_price ?? item?.wholesale_price);
  const hasOwn = Number.isFinite(own) && own > 0;
  let position = null;
  if (hasOwn) {
    if (own < lo) position = "below the others";
    else if (own > hi) position = "above the others";
    else position = "within the range";
  }
  return { lo, hi, count: prices.length, position };
}

export default function PriceContext({ item, alternatives = [] }) {
  const band = priceBand(item, alternatives);
  if (!band) return null;
  return (
    <p data-testid="price-context" className="mt-2 flex items-start gap-1.5 text-micro text-ink-4">
      <Banknote size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>
        Others in {item?.category || "this category"} list between {currency(band.lo)} and{" "}
        {currency(band.hi)} ({band.count} listings)
        {band.position ? ` · this one is ${band.position}` : ""}.
      </span>
    </p>
  );
}
