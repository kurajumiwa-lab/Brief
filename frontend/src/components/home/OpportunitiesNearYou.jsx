import { Link } from "react-router-dom";
import {
  ArrowRight, Briefcase, CalendarDays, ClipboardList, MapPin, Megaphone,
  MessageSquare, Package, Store, Wrench,
} from "lucide-react";
import { kindLabel, listingPrice } from "@/lib/categoryArt";
import { cn } from "@/lib/utils";
import { distanceShort } from "@/lib/distance";

/**
 * OPPORTUNITIES NEAR YOU — the review's third Home section.
 *
 * One compact list, not another card rail. It answers "what could I act on
 * around here?" with the records Home already holds: things for sale or hire,
 * requests, work and community activity. Nothing is fetched twice and nothing
 * is invented — when the feed has nothing, the section says so and offers the
 * two useful next steps.
 *
 * The row is deliberately quieter than a ListingCard. This is the scanning
 * layer: title, kind, place and (when the record states one) a price. Opening
 * it goes to the real record.
 */
const KIND_ICON = {
  listing: Package,
  available: Package,
  service: Wrench,
  provider: Wrench,
  rental: Package,
  event: CalendarDays,
  scheduled: CalendarDays,
  wanted: ClipboardList,
  opportunity: Briefcase,
  post: MessageSquare,
  community: Megaphone,
};

function metaFor(item) {
  const place = String(item.location || item.area_name || "").split(",")[0];
  if (item.distance_km != null) return distanceShort(item.distance_km, true);
  return place || null;
}

export default function OpportunitiesNearYou({ items = [], region = null }) {
  const rows = items.slice(0, 4);
  const moreHref = region ? `/regions?region=${region.slug}` : "/regions";

  return (
    <section aria-labelledby="opportunities-heading" data-testid="opportunities-near-you" className="space-y-3">
      <div className="ds-section-head">
        <div>
          <p className="ds-eyebrow">Close to home</p>
          <h2 id="opportunities-heading" className="mt-1">Opportunities near you</h2>
        </div>
        <Link to={moreHref} className="ds-action">
          See all
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>

      {rows.length === 0 ? (
        <div className="ds-card-premium border-dashed px-4 py-5">
          <span className="ds-badge-gold">Nearby</span>
          <p className="mt-2 text-sm font-bold text-ink-1">Local opportunities appear here</p>
          <p className="mt-1 max-w-md text-2xs leading-relaxed text-ink-3">
            Offers, jobs, referrals and community activity from the records the
            network actually holds. Nothing is showing in this scope yet.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/create?type=wanted" className="ds-cta min-h-10 px-4 text-xs">
              Post a request
            </Link>
            <Link to={moreHref} className="ds-cta-secondary min-h-10 px-4 text-xs">
              Explore nearby
            </Link>
          </div>
        </div>
      ) : (
        <ul className="ds-card-premium divide-y divide-edge-1">
          {rows.map((item) => {
            const Icon = KIND_ICON[item.kind] || Store;
            const meta = metaFor(item);
            const price = item.price_kes != null ? listingPrice(item.price_kes) : null;
            return (
              <li key={`${item.kind}:${item.id}`}>
                <Link
                  to={item.to || "/regions"}
                  data-testid="opportunity-row"
                  className="group flex min-h-14 items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                    <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-ink-1">
                      {item.title || kindLabel(item.kind)}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-2xs text-ink-4">
                      <span className="font-semibold text-ink-3">{kindLabel(item.kind)}</span>
                      {meta && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex min-w-0 items-center gap-0.5">
                            <MapPin size={10} aria-hidden="true" className="shrink-0" />
                            <span className="truncate">{meta}</span>
                          </span>
                        </>
                      )}
                    </span>
                  </span>
                  {price && (
                    <span className={cn(
                      "shrink-0 text-xs font-extrabold tabular-nums",
                      price === "Price on request" ? "text-ink-4" : "text-ink-1",
                    )}>
                      {price}
                    </span>
                  )}
                  <ArrowRight
                    size={14}
                    aria-hidden="true"
                    className="shrink-0 text-ink-4 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-700"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}