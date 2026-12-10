import { Link } from "react-router-dom";
import { ArrowRight, MapPin } from "lucide-react";
import Media from "@/components/ui/Media";
import ShelfHeader from "@/components/home/ShelfHeader";
import NearbyShelf from "@/components/home/NearbyShelf";
import FeaturedDealsShelf from "@/components/home/FeaturedDealsShelf";
import HappeningShelf from "@/components/home/HappeningShelf";
import CommunityShelf from "@/components/home/CommunityShelf";
import StatusCarousel from "@/components/status/StatusCarousel";
import { photoUrl } from "@/lib/photos";
import { REGION_SCOPE_RADIUS_KM, regionAnchor, regionPath } from "@/config/regions";
import { useOutsideStore } from "@/stores/outsideStore";

/**
 * SHELF 04 — AROUND YOU.
 *
 * The review's biggest structural finding: nearby content was "scattered across
 * the page" in four separate shelves (nearby trade, deals, dated rounds, the
 * neighbourhood), each with its own heading, its own "see all" and its own
 * bordered container. Four headings in a row is four sections competing, which
 * is exactly what the review is about.
 *
 * They are one shelf now, under one heading, in one container that is not a
 * card: a featured image, then the listings, then the deals rail, then the
 * rounds, then what the neighbourhood is saying. Each part keeps its own
 * component and its own data — nothing is merged into a new feed — but the
 * *page* reads as one group rather than four.
 *
 * The order inside the shelf is the order a person actually asks the
 * questions: what is for sale → what is cheap → what has a date → who is
 * talking. A part with no records renders nothing, so an empty shelf part never
 * leaves a gap.
 */
export default function AroundYouShelf({
  nearby = [],
  deals = [],
  happening = [],
  community = [],
  region = null,
  eyebrow = "Shelf 04 · Local discovery",
}) {
  const hasAnything = nearby.length || deals.length || happening.length || community.length;
  const moreHref = region ? regionPath(region) : "/regions";
  const placeLabel = region ? region.name : "near you";

  // The status row looks from where this shelf looks from: the person's own
  // point when there is one, else the region's hub.
  const location = useOutsideStore((s) => s.location);
  const statusScope = location?.lat != null && location?.lng != null
    ? { lat: location.lat, lng: location.lng, radius_km: location.radius_km ?? 15 }
    : (() => {
      const hub = region ? regionAnchor(region) : null;
      return hub ? { lat: hub.lat, lng: hub.lng, radius_km: REGION_SCOPE_RADIUS_KM } : null;
    })();

  return (
    <section aria-labelledby="around-you-heading" data-testid="around-you">
      <ShelfHeader
        id="around-you-heading"
        eyebrow={eyebrow}
        title="Around you"
        sentence={`Goods, services, people and events ${region ? `in and around ${region.hub}` : "near you"}.`}
        to={moreHref}
        linkLabel="See all"
      />

      {/* What the shops nearby are saying today, before anything else in the
          shelf: an offer with a clock on it is the most time-critical thing
          on the page. */}
      <StatusCarousel scope={statusScope} className="mt-3" />

      {/* The one featured image. The review is explicit that a single strong
          photograph beats several small competing thumbnails, and that images
          should not be reduced to create minimalism. */}
      <Link
        to={moreHref}
        className="group mt-3 block overflow-hidden rounded-2xl"
        aria-label={`Explore ${placeLabel}`}
      >
        <span className="relative block aspect-[16/9] w-full overflow-hidden bg-surface-3 sm:aspect-[21/9]">
          <Media
            src={photoUrl(region ? "banner-street" : "commerce-street")}
            alt=""
            className="h-full w-full object-cover transition-transform duration-3 group-hover:scale-[1.02]"
          />
          <span className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent" aria-hidden="true" />
          <span className="absolute inset-x-0 bottom-0 p-4">
            <span className="flex items-center gap-1 text-micro font-bold uppercase tracking-[0.12em] text-white/80">
              <MapPin size={11} aria-hidden="true" />
              {placeLabel}
            </span>
            <span className="mt-0.5 block text-lg font-extrabold leading-snug text-white">
              {nearby.length > 0
                ? `${nearby.length} thing${nearby.length === 1 ? "" : "s"} within reach right now`
                : "What the market has near you"}
            </span>
          </span>
        </span>
      </Link>

      {!hasAnything && (
        <div className="mt-3 rounded-2xl border border-dashed border-edge-2 bg-surface-0 px-4 py-5">
          <p className="text-sm font-bold text-ink-1">
            Nothing is listed {region ? `in ${region.name}` : "near you"} yet
          </p>
          <p className="mt-1 max-w-md text-2xs leading-relaxed text-ink-3">
            A shelf stays empty until someone nearby publishes something. You can
            be the first — a listing, a service, a round or a request all appear here.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/create" className="ds-cta min-h-10 px-4 text-xs">
              Publish something
            </Link>
            <Link to={moreHref} className="ds-cta-secondary min-h-10 px-4 text-xs">
              Look further out
            </Link>
          </div>
        </div>
      )}

      {/* One container, divided — not four bordered cards. The rule between
          parts is the only separator; the parts themselves are unframed so the
          photography and the prices carry the structure. */}
      <div className="mt-4 space-y-5">
        <NearbyShelf items={nearby} region={region} embedded />

        {deals.length > 0 && (
          <div className="border-t border-edge-1 pt-4">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-extrabold text-ink-1">Deals nearby</h3>
              <Link to="/discover?kind=spotted" className="text-2xs font-bold text-brand-700 dark:text-brand-300">
                All deals
              </Link>
            </div>
            <FeaturedDealsShelf deals={deals} embedded />
          </div>
        )}

        {happening.length > 0 && (
          <div className="border-t border-edge-1 pt-4">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-extrabold text-ink-1">Happening soon</h3>
              <Link to={moreHref} className="inline-flex items-center gap-1 text-2xs font-bold text-brand-700 dark:text-brand-300">
                All events
                <ArrowRight size={12} aria-hidden="true" />
              </Link>
            </div>
            <HappeningShelf items={happening} region={region} embedded />
          </div>
        )}

        {community.length > 0 && (
          <div className="border-t border-edge-1 pt-4">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-extrabold text-ink-1">From the neighbourhood</h3>
              <Link to="/regions?filter=rounds" className="text-2xs font-bold text-brand-700 dark:text-brand-300">
                See all
              </Link>
            </div>
            <CommunityShelf items={community} embedded />
          </div>
        )}
      </div>

      <p className="mt-3 text-2xs text-ink-4" data-testid="around-you-disclosure">
        Nearest first. Nothing here is paid placement.
      </p>
    </section>
  );
}
