import { useEffect, useState } from "react";
import { Truck } from "lucide-react";
import { corridorAPI } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { useOutsideStore } from "@/stores/outsideStore";
import { homeRegion } from "@/lib/homeRegion";
import { cn } from "@/lib/utils";

/**
 * THE CORRIDOR DELIVERY ETA — "arrives via the Friday run"
 * (docs/market-read-sharkninja.md, roadmap 1: "the market run *is* the
 * logistics — the runner earns the parcel fee; the buyer earns the gap").
 *
 * The next open run taking orders that serves the *buyer's own* corridor,
 * read from the same point home's "around you" shelf trusts — the device's
 * fix, the area they chose, their business address as the honest fallback.
 * When that point names no region, or no run is taking orders for it, this
 * renders nothing rather than promising a date it cannot stand behind. The
 * response is market information: it never names who organises a run or who
 * ordered into it.
 */
export default function CorridorArrival({ className = "" }) {
  const location = useOutsideStore((s) => s.location);
  const me = useAuthStore((s) => s.vendor);
  const region = homeRegion(location, me);
  const regionSlug = region?.slug || "";
  const [next, setNext] = useState(null);

  useEffect(() => {
    let live = true;
    setNext(null);
    if (!regionSlug) return undefined;
    const request = corridorAPI?.nextRun?.(regionSlug);
    if (!request?.then) return undefined;
    request
      .then((response) => { if (live) setNext(response.data || null); })
      .catch(() => { if (live) setNext(null); });
    return () => { live = false; };
  }, [regionSlug]);

  if (!next?.available) return null;

  const closes = next.order_deadline
    ? new Date(next.order_deadline).toLocaleDateString("en-KE", { day: "numeric", month: "short" })
    : "";

  return (
    <section
      data-testid="corridor-arrival"
      aria-labelledby="corridor-arrival-heading"
      className={cn("rounded-2xl border border-edge-1 bg-surface-1 p-5", className)}
    >
      <div className="flex items-center gap-1.5">
        <Truck size={14} className="shrink-0 text-brand-700 dark:text-brand-300" aria-hidden="true" />
        <h2 id="corridor-arrival-heading" className="text-sm font-bold text-ink-1">
          When it can reach you
        </h2>
      </div>

      <p className="mt-2 text-xs leading-5 text-ink-2">
        <span className="font-bold text-ink-1">{next.arrival_phrase}</span>
        {" — "}
        {next.title} buys at {next.market_name}{next.market_city && next.market_city !== next.market_name ? `, ${next.market_city}` : ""}.
        {closes ? (
          <span className="text-ink-3"> Orders close {closes}.</span>
        ) : null}
      </p>

      <p className="mt-2 text-2xs text-ink-4">
        A run is a real scheduled trip — you order before it leaves, and it carries goods into {next.scope_label || region?.name || "your region"}.
      </p>
    </section>
  );
}
