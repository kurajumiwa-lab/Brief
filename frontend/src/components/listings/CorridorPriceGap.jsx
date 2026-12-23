import { useEffect, useState } from "react";
import { Route } from "lucide-react";
import { corridorAPI } from "@/lib/api";
import { regionFromPlace } from "@/config/regions";
import { currency, num } from "@/lib/formatters";
import { cn } from "@/lib/utils";

/**
 * THE PRICE ALONG THE CORRIDOR — the price-gap card
 * (docs/market-read-sharkninja.md §4: "corridors: price ranges per route make
 * the markup honest — 'these run KSh 37,000 in Nairobi; shops out there ask
 * 45,000.'").
 *
 * The range is a 45-day interquartile band from confirmed local trades — the
 * same public read the Create screen uses — and the endpoint is allowed to
 * answer { available: false }, in which case this card renders nothing
 * rather than inventing a number. The listing's own declared price is then
 * placed against that band: below, within, or above, with the exact gap in
 * shillings. The response never contains seller identities, and none are
 * implied here.
 */
export default function CorridorPriceGap({ item, sellerPlace, className = "" }) {
  const [hint, setHint] = useState(null);
  const region = regionFromPlace(sellerPlace || "");
  const regionSlug = region?.slug || "";
  const category = item?.category || "";

  useEffect(() => {
    let live = true;
    setHint(null);
    if (!regionSlug || !category) return undefined;
    const request = corridorAPI?.priceHint?.(regionSlug, { category });
    if (!request?.then) return undefined;
    request
      .then((response) => { if (live) setHint(response.data || null); })
      .catch(() => { if (live) setHint(null); });
    return () => { live = false; };
  }, [regionSlug, category]);

  if (!hint?.available) return null;

  const p25 = Number(hint.p25_kes);
  const p75 = Number(hint.p75_kes);
  const median = Number(hint.median_kes);
  const sample = Number(hint.sample_count || 0);
  if (!Number.isFinite(p25) || !Number.isFinite(p75)) return null;

  // The page's own headline price convention: the wholesale rate when one is
  // declared, else the single-unit price. Nothing is computed from air.
  const ownRaw = item?.wholesale_price ?? item?.unit_price;
  const own = Number(ownRaw);
  const hasOwn = Number.isFinite(own) && own > 0;
  const scope = hint.scope_label || region?.name || "this region";

  let position = null;
  if (hasOwn) {
    if (own < p25) {
      position = { key: "below", text: `This line sits ${currency(p25 - own)} below the local range.` };
    } else if (own > p75) {
      position = { key: "above", text: `This line sits ${currency(own - p75)} above the local range.` };
    } else {
      position = { key: "within", text: "This line sits within the local range." };
    }
  }

  return (
    <section
      data-testid="corridor-price-gap"
      aria-labelledby="corridor-gap-heading"
      className={cn("rounded-2xl border border-edge-1 bg-surface-1 p-5", className)}
    >
      <div className="flex items-center gap-1.5">
        <Route size={14} className="shrink-0 text-brand-700 dark:text-brand-300" aria-hidden="true" />
        <h2 id="corridor-gap-heading" className="text-sm font-bold text-ink-1">
          The price along the corridor
        </h2>
      </div>

      <p className="mt-2 text-xs leading-5 text-ink-2">
        Confirmed trades in {scope} put {category} at{" "}
        <span className="font-bold tabular-nums text-ink-1">{currency(p25)}–{currency(p75)}</span>
        {Number.isFinite(median) && median > 0 ? (
          <> — median <span className="font-bold tabular-nums text-ink-1">{currency(median)}</span></>
        ) : null}
        .{" "}
        <span className="text-ink-3">
          {num(sample)} confirmed local trade{sample === 1 ? "" : "s"} over 45 days.
        </span>
      </p>

      {position ? (
        <p
          data-testid="corridor-gap-position"
          data-position={position.key}
          className={cn(
            "mt-2 text-xs font-semibold",
            position.key === "within" ? "text-brand-700 dark:text-brand-300" : "text-ink-1",
          )}
        >
          {position.text}
        </p>
      ) : (
        <p className="mt-2 text-2xs text-ink-4">
          This line has no declared price, so it is not placed against the range.
        </p>
      )}
    </section>
  );
}
