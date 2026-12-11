import { Link } from "react-router-dom";
import { ArrowRight, Briefcase, MapPin, Store, UserRound } from "lucide-react";
import Media from "@/components/ui/Media";
import NearbyShelf from "@/components/home/NearbyShelf";
import HappeningShelf from "@/components/home/HappeningShelf";
import CommunityShelf from "@/components/home/CommunityShelf";
import FeaturedDealsShelf from "@/components/home/FeaturedDealsShelf";
import StatusCarousel from "@/components/status/StatusCarousel";
import IdentityStrip from "@/components/home/IdentityStrip";
import WeekBand from "@/components/home/WeekBand";
import EditionCard from "@/components/editions/EditionCard";
import { photoUrl } from "@/lib/photos";
import { REGION_SCOPE_RADIUS_KM, regionAnchor, regionPath } from "@/config/regions";
import { useOutsideStore } from "@/stores/outsideStore";

/**
 * DISCOVER WHAT'S HAPPENING — the living neighbourhood below the desktop.
 * ============================================================================
 *
 * The eight windows are Wasta's operating system. This feed is Wasta's living
 * neighbourhood: content, not another collection of dashboards. The review
 * that shaped it named five rules and this file keeps all five:
 *
 *   1. NO DUPLICATED NAVIGATION   nothing here re-opens a window's dashboard;
 *                                  each block previews content and steps aside.
 *   2. NO EMPTY COUNTERS          a count appears only when something is real.
 *   3. ONE DISCOVERY FEED         offers, nearby things, community talk and
 *                                  stories appear as content in one flow.
 *   4. PERSONALISED               location, relevance and freshness first.
 *   5. PROGRESSIVE DISCLOSURE     a short preview; the shelf does the rest.
 *
 * Five blocks, in the order the neighbourhood actually moves:
 *
 *   01  AROUND YOUR NEIGHBOURHOOD  goods, services and activities close by
 *   02  OPPORTUNITIES AROUND YOU   local work and business openings
 *   03  COMMUNITY CONNECTIONS      talk, meetups, and the meet-nearby layer
 *   04  STORIES & LOCAL HIGHLIGHTS deals spotted and stories published
 *   05  YOUR PERSONAL ACTIVITY     identity, progress and — optionally — the week
 *
 * Every shelf part below is the same tested component the old home used, in
 * embedded form: no second heading, no second feed. A part with no records
 * renders nothing, so an empty part never leaves a gap.
 */
export default function DiscoverFeed({
  nearby = [],
  happening = [],
  deals = [],
  community = [],
  region = null,
  name = "there",
  page = {},
  institution = null,
  rank = null,
  workCount = 0,
  stories = [],
  // The week band — optional by design. Collapsed under its own summary line;
  // every booking, pass and confirmation still works when it is opened.
  agenda = [],
  agendaLoading = false,
  agendaError = "",
  onRetryAgenda,
  onOpenPass,
  onConfirmTrade,
  confirmingId,
  taskDays = [],
  taskData = null,
  onTasksChanged,
  defaultRegion,
  town,
  sharePrompts = [],
  onShared,
}) {
  const hasLocal = nearby.length || happening.length || deals.length || community.length;
  const moreHref = region ? regionPath(region) : "/regions";
  const placeLabel = region ? region.name : "near you";

  // The status row looks from where the feed looks from: the person's own
  // point when there is one, else the region's hub.
  const location = useOutsideStore((s) => s.location);
  const statusScope = location?.lat != null && location?.lng != null
    ? { lat: location.lat, lng: location.lng, radius_km: location.radius_km ?? 15 }
    : (() => {
      const hub = region ? regionAnchor(region) : null;
      return hub ? { lat: hub.lat, lng: hub.lng, radius_km: REGION_SCOPE_RADIUS_KM } : null;
    })();

  // Honest progress facts for block 05 — each one shown only when it is true.
  const facts = [];
  if (rank) facts.push(`Level ${rank.level} of 5`);
  if (page?.counts?.trades) facts.push(`${page.counts.trades} trade${page.counts.trades === 1 ? "" : "s"} completed`);
  if (page?.counts?.offers) facts.push(`${page.counts.offers} offer${page.counts.offers === 1 ? "" : "s"} live`);
  if (page?.counts?.verified) facts.push("Verified");

  // The week is OPTIONAL: its disclosure exists only when there is something
  // in it to disclose. An empty "Your week" shell is an empty counter.
  const hasWeek =
    agenda.length > 0 || agendaLoading || Boolean(agendaError) || Boolean(taskData);

  return (
    <section aria-labelledby="discover-feed-heading" data-testid="discover-feed" className="space-y-10">
      <header>
        <p className="text-micro font-bold uppercase tracking-[0.14em] text-ink-4">Discover</p>
        <h2
          id="discover-feed-heading"
          className="mt-1 font-display text-2xl font-semibold leading-tight tracking-tight text-ink-1 sm:text-3xl"
        >
          Discover what&apos;s happening
        </h2>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-3">
          A living look at the neighbourhood around you — not another dashboard.
        </p>
      </header>

      {/* ── 01 · AROUND YOUR NEIGHBOURHOOD ─────────────────────────────── */}
      <FeedBlock
        n="01"
        testId="feed-nearby"
        title="Around your neighbourhood"
        blurb={`Relevant goods, services and activities close to ${placeLabel}.`}
        action={{ label: "Explore nearby", to: moreHref }}
      >
        <FeatureMedia
          subject={region ? "banner-street" : "commerce-street"}
          placeLabel={placeLabel}
          headline={
            nearby.length > 0
              ? `${nearby.length} thing${nearby.length === 1 ? "" : "s"} within reach right now`
              : "What the market has near you"
          }
          to={moreHref}
        />

        {/* What the shops nearby are saying today: real local talk, first. */}
        <StatusCarousel scope={statusScope} className="mt-4" />

        {hasLocal ? (
          <div className="mt-4 space-y-5">
            <NearbyShelf items={nearby} region={region} embedded />
            <HappeningShelf items={happening} region={region} embedded />
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-dashed border-edge-2 bg-surface-0 px-4 py-5">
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

        <p className="mt-3 text-2xs text-ink-4" data-testid="around-you-disclosure">
          Nearest first. Nothing here is paid placement.
        </p>
      </FeedBlock>

      {/* ── 02 · OPPORTUNITIES AROUND YOU ──────────────────────────────── */}
      <FeedBlock
        n="02"
        testId="feed-opportunities"
        title="Opportunities around you"
        blurb="Openings the neighbourhood is offering right now."
      >
        <div className="mt-4 divide-y divide-edge-1 overflow-hidden rounded-2xl border border-edge-1 bg-surface-1">
          <FeedRow
            icon={Briefcase}
            tint="bg-gold-50 text-gold-700"
            title="Local work and tasks"
            blurb="Jobs, errands, deliveries and paid assignments."
            count={workCount > 0 ? workCount : null}
            countLabel="open now"
            to="/tasks"
          />
          <FeedRow
            icon={Store}
            tint="bg-brand-50 text-brand-800"
            title="Business opportunities"
            blurb="Local suppliers, customers and business connections."
            to="/market-opportunities"
          />
        </div>
      </FeedBlock>

      {/* ── 03 · COMMUNITY CONNECTIONS ─────────────────────────────────── */}
      <FeedBlock
        n="03"
        testId="feed-community"
        title="Community connections"
        blurb="Groups, local discussions, meetups and trusted connections."
        action={{ label: "Explore community", to: "/community" }}
      >
        <FeatureMedia
          subject="banner-people"
          placeLabel="The neighbourhood"
          headline={
            community.length > 0
              ? `${community.length} conversation${community.length === 1 ? "" : "s"} near you`
              : "Who is around you"
          }
        />
        <div className="mt-4">
          <CommunityShelf items={community} embedded limit={3} />
        </div>

        {/* THE PEOPLE LAYER — integrated with Community, one banner, one
            action, and the privacy promise kept in one sentence. */}
        <div
          data-testid="meet-nearby"
          className="mt-4 rounded-2xl bg-brand-700 px-4 py-4 text-white"
        >
          <p className="text-micro font-bold uppercase tracking-[0.14em] text-gold-300">
            Meet nearby
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {["Co-buy", "Delivery", "Meetups"].map((chip) => (
              <span
                key={chip}
                className="rounded-full border border-white/25 px-2.5 py-1 text-2xs font-semibold text-white/90"
              >
                {chip}
              </span>
            ))}
          </div>
          <p className="mt-2.5 text-2xs leading-relaxed text-white/85">
            Approximate area until you both agree to meet. Report and block controls
            are on every row.
          </p>
          <Link
            to="/network?tab=suggested"
            className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-bold text-brand-800 transition-colors hover:bg-brand-50"
          >
            Explore connections
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </FeedBlock>

      {/* ── 04 · STORIES AND LOCAL HIGHLIGHTS ──────────────────────────── */}
      <FeedBlock
        n="04"
        testId="feed-stories"
        title="Stories and local highlights"
        blurb="Interesting businesses, neighbourhood stories and useful discoveries — from Wasta Editions, the African Stories Network."
        action={{ label: "Read more", to: "/editions" }}
      >
        <FeatureMedia
          subject="hero-market"
          placeLabel="From the network"
          headline={
            stories.length > 0
              ? `${stories.length} new ${stories.length === 1 ? "story" : "stories"} published`
              : "Stories worth passing on"
          }
          to="/editions"
        />
        {(deals.length > 0 || stories.length > 0) && (
          <div className="mt-4 space-y-5">
            {/* Useful discoveries: the deals shops nearby are running. */}
            <FeaturedDealsShelf deals={deals} embedded />
            {stories.length > 0 && (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {stories.slice(0, 3).map((edition) => (
                  <li key={edition.id || edition.slug}>
                    <EditionCard edition={edition} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </FeedBlock>

      {/* ── 05 · YOUR PERSONAL ACTIVITY ────────────────────────────────── */}
      <FeedBlock
        n="05"
        testId="feed-you"
        title="Your personal activity"
        blurb="A compact, personalised summary of your recent activity, saved items and progress."
        action={{ label: "View my activity", to: "/you" }}
      >
        <div className="mt-4 rounded-2xl border border-edge-1 bg-surface-1 p-4">
          <IdentityStrip name={name} page={page} institution={institution} />

          {facts.length > 0 && (
            <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs font-semibold text-ink-3">
              <UserRound size={12} className="text-ink-4" aria-hidden="true" />
              {facts.map((fact) => (
                <span key={fact} className="rounded-full bg-surface-2 px-2.5 py-1 text-ink-2">
                  {fact}
                </span>
              ))}
            </p>
          )}

          {/* THE WEEK, OPTIONAL. The summary line is the personal activity
              summary; opening it keeps every booking, pass and confirmation
              exactly where it has always worked. Nothing booked, no shell. */}
          {hasWeek && (
            <details className="group mt-3 rounded-xl bg-surface-2/60 px-3.5 py-3" data-testid="your-week-details">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-bold text-ink-1 marker:hidden">
                <span>
                  Your week
                  {agenda.length > 0 && (
                    <span className="ml-2 font-semibold text-ink-3">
                      {agenda.length} thing{agenda.length === 1 ? "" : "s"} on it
                    </span>
                  )}
                  {agenda.length === 0 && !agendaLoading && (
                    <span className="ml-2 font-semibold text-ink-4">nothing booked</span>
                  )}
                </span>
                <span
                  aria-hidden="true"
                  className="text-micro font-semibold text-ink-4 transition-transform group-open:rotate-180"
                >
                  ▾
                </span>
              </summary>
              <div className="mt-3 border-t border-edge-1 pt-3">
                <WeekBand
                  agenda={agenda}
                  agendaLoading={agendaLoading}
                  agendaError={agendaError}
                  onRetryAgenda={onRetryAgenda}
                  onOpenPass={onOpenPass}
                  onConfirmTrade={onConfirmTrade}
                  confirmingId={confirmingId}
                  taskDays={taskDays}
                  taskData={taskData}
                  onTasksChanged={onTasksChanged}
                  defaultRegion={defaultRegion}
                  town={town}
                  sharePrompts={sharePrompts}
                  onShared={onShared}
                />
              </div>
            </details>
          )}
        </div>
      </FeedBlock>
    </section>
  );
}

/**
 * ONE BLOCK — number, title, a line of why, optional media, content, and at
 * most one way out. The shape repeats five times so the feed reads as one
 * editorial column rather than five shelves.
 */
function FeedBlock({ n, title, blurb, action, testId, children }) {
  return (
    <section aria-labelledby={`feed-block-${n}`} data-testid={testId}>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h3
            id={`feed-block-${n}`}
            className="text-xl font-extrabold leading-snug tracking-tight text-ink-1 sm:text-2xl"
          >
            <span className="mr-2 text-ink-4" aria-hidden="true">{n} ·</span>
            {title}
          </h3>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-ink-3">{blurb}</p>
        </div>
        {action && (
          <Link
            to={action.to}
            className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-1 text-xs font-bold text-brand-700 transition-colors hover:text-brand-800"
          >
            {action.label}
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/**
 * THE FEATURED IMAGE of a block: one strong photograph, the place it speaks
 * from, and one honest headline. Decorative — the words beside it already say
 * what the block is (photo library rule 1).
 */
function FeatureMedia({ subject, placeLabel, headline, to }) {
  const media = (
    <span className="relative block aspect-[16/9] w-full overflow-hidden rounded-2xl bg-surface-3">
      <Media
        src={photoUrl(subject)}
        alt=""
        className="h-full w-full object-cover"
      />
      <span
        className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent"
        aria-hidden="true"
      />
      <span className="absolute inset-x-0 bottom-0 p-4">
        <span className="flex items-center gap-1 text-micro font-bold uppercase tracking-[0.12em] text-white/80">
          <MapPin size={11} aria-hidden="true" />
          {placeLabel}
        </span>
        <span className="mt-0.5 block text-lg font-extrabold leading-snug text-white">
          {headline}
        </span>
      </span>
    </span>
  );
  return (
    <div className="mt-4">
      {to ? (
        <Link to={to} className="group block overflow-hidden rounded-2xl">
          <span className="block transition-transform duration-300 group-hover:scale-[1.02]">{media}</span>
        </Link>
      ) : (
        media
      )}
    </div>
  );
}

/**
 * ONE OPPORTUNITY ROW — a destination that exists whether or not there is a
 * count to show. The count chip is optional and never zero.
 */
function FeedRow({ icon: Icon, tint, title, blurb, count = null, countLabel = "", to }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface-2"
      data-testid={`feed-row-${to}`}
    >
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tint}`}>
        <Icon size={17} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-extrabold text-ink-1">{title}</span>
          {count != null && (
            <span className="shrink-0 rounded-full bg-accent-50 px-2 py-0.5 text-[0.62rem] font-bold text-accent-700">
              {count} {countLabel}
            </span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-2xs text-ink-3">{blurb}</span>
      </span>
      <ArrowRight size={14} className="shrink-0 text-ink-4" aria-hidden="true" />
    </Link>
  );
}
