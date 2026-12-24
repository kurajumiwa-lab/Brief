import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Plus, Store, Briefcase, UserRound, X } from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Modal from "@/components/ui/Modal";
import Media from "@/components/ui/Media";
import NearbyShelf from "@/components/home/NearbyShelf";
import NearbyBusinesses from "@/components/nearby/NearbyBusinesses";
import HappeningShelf from "@/components/home/HappeningShelf";
import CommunityShelf from "@/components/home/CommunityShelf";
import FeaturedDealsShelf from "@/components/home/FeaturedDealsShelf";
import StatusCarousel from "@/components/status/StatusCarousel";
import CuratedEdit from "@/components/home/CuratedEdit";
import WhyWasta from "@/components/home/WhyWasta";
import IdentityStrip from "@/components/home/IdentityStrip";
import WeekBand from "@/components/home/WeekBand";
import { EditionLead, EditionRow } from "@/components/editions/EditionLead";
import DailyBriefCard from "@/components/digest/DailyBriefCard";
import BusinessPowerCard from "@/components/digest/BusinessPowerCard";
import DigestEditions from "@/components/digest/DigestEditions";
import SubmitStoryCard from "@/components/digest/SubmitStoryCard";
import {
  addCustomBookmark,
  bookmarkImage,
  DESTINATIONS,
  destinationLabel,
  IMAGE_CHOICES,
  loadCustom,
  removeCustomBookmark,
  SYSTEM_BOOKMARKS,
} from "@/lib/discoveryBookmarks";
import { photoUrl } from "@/lib/photos";
import { REGION_SCOPE_RADIUS_KM, regionAnchor, regionPath } from "@/config/regions";
import { useOutsideStore } from "@/stores/outsideStore";

/**
 * THE DISCOVERY FEED — one editorial flow. Nothing hides under a cover.
 * ============================================================================
 *
 * This used to be a DVD menu: six covers and one stage, so a passer-by who
 * never tapped a cover never learned that stories, events, work, community
 * or their own week existed at all. The market moves the other way — the
 * news card sits IN the feed and every shelf is met on the scroll.
 *
 * So the stage is gone. What remains is one flow in six movements, each
 * wearing its cover as a small section mark: the picture and the two-word
 * label are still the identity, but they label visible content instead of
 * hiding it. The cover's picture is still its one named door — tapping the
 * mark opens the destination it has always opened.
 *
 *   STORIES    the network's editions lead the feed — editorial, product
 *              linked and sponsored, each labelled where it is read
 *   NEAR YOU   statuses, nearby trade and live deals, nearest first
 *   EVENTS     dated rounds and what's on
 *   WORK       the two honest destinations, counts or no counts
 *   COMMUNITY  the neighbourhood talk and the meet-nearby layer
 *   YOU        identity, honest facts, and the week when there is one
 *
 * Below them, Your bookmarks keeps the reader's own collection of covers —
 * authored through the "+", each one a direct door. That is the only shelf
 * that scrolls with its reader's taste; the system's movements are fixed and
 * always visible.
 *
 * THE FIVE LOWER-HOME RULES STILL HOLD:
 *   1. NO DUPLICATED NAVIGATION   every door steps aside to a shelf;
 *   2. NO EMPTY COUNTERS          a count appears only when something is real;
 *   3. ONE DISCOVERY FEED         everything above is content in one flow;
 *   4. PERSONALISED               location, relevance and freshness first;
 *   5. PROGRESSIVE DISCLOSURE     the story layer leads, taste sits below.
 *
 * Every shelf part is the same tested component the home has used, embedded:
 * no second heading, no second feed. A part with no records renders nothing,
 * so an empty part never leaves a gap.
 */
const fmtRunDate = (iso) => {
  try { return new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short" }); } catch { return ""; }
};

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

  const location = useOutsideStore((s) => s.location);
  const statusScope = location?.lat != null && location?.lng != null
    ? { lat: location.lat, lng: location.lng, radius_km: location.radius_km ?? 15 }
    : (() => {
      const hub = region ? regionAnchor(region) : null;
      return hub ? { lat: hub.lat, lng: hub.lng, radius_km: REGION_SCOPE_RADIUS_KM } : null;
    })();

  // Honest progress facts — each one shown only when it is true.
  const facts = [];
  if (rank) facts.push(`Level ${rank.level} of 5`);
  if (page?.counts?.trades) facts.push(`${page.counts.trades} trade${page.counts.trades === 1 ? "" : "s"} completed`);
  if (page?.counts?.offers) facts.push(`${page.counts.offers} offer${page.counts.offers === 1 ? "" : "s"} live`);
  if (page?.counts?.verified) facts.push("Verified");

  // The week is OPTIONAL: its disclosure exists only when there is something
  // in it to disclose. An empty "Your week" shell is an empty counter.
  const hasWeek =
    agenda.length > 0 || agendaLoading || Boolean(agendaError) || Boolean(taskData);

  // THE MOVEMENTS — system covers as section marks, in the order the
  // neighbourhood moves. The story layer leads: that is the drift.
  const covers = useMemo(
    () => Object.fromEntries(SYSTEM_BOOKMARKS.map((cover) => [cover.key, cover])),
    [],
  );

  // THE READER'S OWN COLLECTION — authored covers, direct doors, no stage.
  const [custom, setCustom] = useState(loadCustom);
  const [sheet, setSheet] = useState(false);
  // The near-you edit (docs/market-read-sharkninja.md): the tab filters the
  // same records below — one record, one place, curated.
  const [editTab, setEditTab] = useState("all");
  // Runs taking orders (docs/market-read-sharkninja.md, roadmap 2): "a
  // traveller accepts orders before the trip". They ride the near-you trade
  // but render as their own quiet strip — never as a listing card, and never
  // hidden in a console a passer-by would never open.
  const runs = nearby.filter((item) => item?.kind === "run");
  const goods = nearby.filter((item) => item?.kind !== "run");
  const editItems = editTab === "all" ? goods : goods.filter((item) => String(item?.category || "") === editTab);
  // The near-you edit wears the trade calendar (P2): the next REAL event,
  // named in the header. Nothing dated ahead, nothing said.
  const occasion = happening.find((h) => h?.starts_at && Date.parse(h.starts_at) > Date.now())?.title || null;

  // The one live image the merch & services mark may wear (rule 1).
  const live = nearby[0] || deals[0] || null;
  const doorHref = (cover) => (cover.key === "nearby" ? moreHref : cover.target);

  return (
    <section aria-label="Discovery feed" data-testid="discover-feed" className="space-y-6">
{/* ── STORIES — the editorial layer leads the feed ───────────────── */}
      <section data-testid="feed-stories" aria-label="Stories">
        <SectionMark cover={covers.stories} live={live} doorHref={doorHref} />
        <div className="mt-1 flex items-center justify-between px-0.5">
          <p className="text-2xs font-medium text-ink-4">The African Stories Network</p>
          <Link to="/editions" className="text-2xs font-bold text-brand-700 dark:text-brand-300" data-testid="stories-see-all">
            See all →
          </Link>
        </div>
        {stories.length > 0 ? (
          <div className="mt-2.5 space-y-2">
            <EditionLead edition={stories[0]} compact />
            {stories.length > 1 && (
              <ul className="divide-y divide-edge-1 overflow-hidden rounded-2xl bg-surface-1 shadow-sm">
                {stories.slice(1, 3).map((edition) => (
                  <EditionRow key={edition.id || edition.slug} edition={edition} />
                ))}
              </ul>
            )}
          </div>
        ) : (
          /* No stories, no invention — one quiet line so a passer-by still
             learns the shelf exists and can be its first voice. */
          <div className="mt-2.5 rounded-2xl border border-dashed border-edge-2 bg-surface-0 px-4 py-3">
            <p className="text-xs leading-relaxed text-ink-3">
              Stories, product news and partner messages publish here.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Link to="/editions" className="ds-cta-secondary min-h-9 px-3 text-2xs">
                Read the network
              </Link>
              <Link to="/editions/new" className="ds-cta min-h-9 px-3 text-2xs">
                Write the first one
              </Link>
            </div>
          </div>
        )}
        {/* Today's brief and the Business Power question stand with the
            stories — editorial content in the editorial movement. The
            condensed reads move to their own place in the order below. */}
        <DailyBriefCard />
        <BusinessPowerCard />
      </section>

      {/* ── CONDENSED READS — compact preview cards (spec position 6) ──── */}
      <section data-testid="feed-reads" aria-label="Condensed reads">
        <DigestEditions />
        <SubmitStoryCard />
      </section>

{/* ── COMMUNITY — the neighbourhood talk and the people layer ───── */}
      <section data-testid="feed-community" aria-label="Community">
        <SectionMark cover={covers.community} live={live} doorHref={doorHref} />
        <div className="mt-2.5">
          <CommunityShelf items={community} embedded limit={3} />
          {/* THE PEOPLE LAYER — one banner, one action, and the privacy
              promise kept in one sentence. */}
          <div
            data-testid="meet-nearby"
            className="mt-3 rounded-2xl bg-brand-700 px-4 py-4 text-white"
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
        </div>
      </section>

{/* ── WORK — the two honest destinations ────────────────────────── */}
      <section data-testid="feed-opportunities" aria-label="Work">
        <SectionMark cover={covers.work} live={live} doorHref={doorHref} />
        <div className="mt-2.5 divide-y divide-edge-1 overflow-hidden rounded-2xl bg-surface-1 shadow-sm">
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
      </section>

{/* ── EVENTS — dated rounds and what's on ───────────────────────── */}
      <section data-testid="feed-events" aria-label="Events">
        <SectionMark cover={covers.events} live={live} doorHref={doorHref} />
        <div className="mt-2.5">
          {happening.length > 0 ? (
            <HappeningShelf items={happening} region={region} embedded />
          ) : (
            <div className="rounded-xl border border-dashed border-edge-2 bg-surface-0 px-4 py-3.5">
              <p className="text-sm font-bold text-ink-1">Nothing scheduled near you yet</p>
              <p className="mt-0.5 text-2xs leading-relaxed text-ink-3">
                A round starts with one person setting a time and a meeting place.
              </p>
              <Link to="/create" className="ds-cta mt-2.5 min-h-9 px-3 text-2xs">Publish a round or event</Link>
            </div>
          )}
        </div>
      </section>

{/* ── NEAR YOU — statuses, nearby trade, live deals ──────────────── */}
      <section data-testid="feed-nearby" aria-label="Near you">
        <SectionMark cover={covers.nearby} live={live} doorHref={doorHref} />
        <div className="mt-2.5">
          <StatusCarousel scope={statusScope} />
          {hasLocal ? (
            <div className="mt-3 space-y-4">
              {/* Runs taking orders — time-bound, so they lead the trade. */}
              {runs.length > 0 && (
                <div data-testid="feed-runs" className="overflow-hidden rounded-2xl bg-surface-1 shadow-sm">
                  <div className="flex items-center justify-between px-4 pt-3">
                    <p className="text-xs font-bold text-ink-1">Taking orders</p>
                    <Link to="/locks" className="text-2xs font-semibold text-brand-700 dark:text-brand-300">All runs</Link>
                  </div>
                  <ul className="divide-y divide-edge-1">
                    {runs.slice(0, 3).map((r) => (
                      <li key={r.id}>
                        <Link to={r.to || "/locks"} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-ink-1">{r.title}</span>
                            <span className="block truncate text-2xs text-ink-3">{r.summary}</span>
                          </span>
                          <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-2xs font-semibold text-brand-800 dark:bg-brand-500/10 dark:text-brand-200">
                            {r.meta?.order_deadline ? `Closes ${fmtRunDate(r.meta.order_deadline)}` : "Open"}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <p className="px-4 py-2 text-2xs text-ink-4">A traveller accepts orders before the trip — your zone never blocks an order.</p>
                </div>
              )}
              {/* The near-you edit (docs/market-read-sharkninja.md): campaign
                  aura over real goods — persona tabs from the categories
                  actually present, filtering the same records below. */}
              <CuratedEdit items={goods} active={editTab} onChange={setEditTab} occasion={occasion} />
              {/* Business altitude first (docs/market-read-gps-business-finders.md):
                  who is near, priced and proven, one action into the network —
                  then the goods at item altitude, the seven facts on every card. */}
              <NearbyBusinesses items={editItems} />
              <NearbyShelf items={editItems} region={region} embedded />
              <FeaturedDealsShelf deals={deals} embedded />
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-edge-2 bg-surface-0 px-4 py-5">
              <p className="text-sm font-bold text-ink-1">
                Nothing is listed {region ? `in ${region.name}` : "near you"} yet
              </p>
              <p className="mt-1 text-2xs leading-relaxed text-ink-3">
                Be the first — a listing, a service, a round or a request all appear here.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link to="/create" className="ds-cta min-h-10 px-4 text-xs">Publish something</Link>
                <Link to={moreHref} className="ds-cta-secondary min-h-10 px-4 text-xs">Look further out</Link>
              </div>
            </div>
          )}
          <p className="mt-2.5 text-2xs text-ink-4" data-testid="around-you-disclosure">
            Nearest first. Nothing here is paid placement.
          </p>
        </div>
      </section>

      {/* ── DIASPORA — a compact card, not an oversized banner (spec 11) ── */}
      <section data-testid="feed-diaspora" aria-label="Diaspora offers">
        <div className="flex items-center gap-3 rounded-xl border border-edge-1 bg-surface-1 p-3.5 shadow-sm">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gold-50 text-gold-700">
            <Store size={17} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-micro font-bold uppercase tracking-[0.12em] text-gold-700 dark:text-gold-300">
              From the diaspora
            </span>
            <span className="mt-0.5 block truncate text-sm font-bold text-ink-1">
              Gift your loved ones in Kenya
            </span>
            <span className="mt-0.5 block truncate text-2xs text-ink-3">
              Sellers deliver within Kenya — you pay them directly.
            </span>
          </span>
          <Link
            to="/browse?search=diaspora-gift"
            className="shrink-0 text-2xs font-bold text-brand-700 dark:text-brand-300"
            data-testid="diaspora-link"
          >
            See diaspora gifts →
          </Link>
        </div>
      </section>

{/* ── YOU — identity, honest facts, the week when there is one ──── */}
      <section data-testid="feed-you" aria-label="You">
        <SectionMark cover={covers.you} live={live} doorHref={doorHref} />
        <div className="mt-2.5 rounded-2xl bg-surface-1 p-4 shadow-sm">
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
          {/* THE WEEK, OPTIONAL. Nothing booked, no shell. */}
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
      </section>

{/* ── YOUR BOOKMARKS — the reader's own covers, direct doors ────── */}
      <section aria-label="Your bookmarks" data-testid="your-bookmarks">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-micro font-bold uppercase tracking-[0.14em] text-ink-4">
            Your bookmarks
          </h2>
          <button
            type="button"
            aria-label="Add a bookmark"
            data-testid="bookmark-add"
            onClick={() => setSheet(true)}
            className="ds-focus grid h-8 w-8 place-items-center rounded-full border border-dashed border-edge-2 text-ink-4 hover:border-brand-500 hover:text-brand-700"
          >
            <Plus size={15} aria-hidden="true" />
          </button>
        </div>
        {custom.length > 0 && (
          <ul className="mt-2.5 flex gap-2.5 overflow-x-auto pb-1">
            {custom.map((cover) => (
              <li key={cover.id} className="w-28 shrink-0">
                <Link
                  to={cover.target}
                  className="ds-focus group block"
                  data-testid={`bookmark-${cover.id}`}
                >
                  <Media
                    src={bookmarkImage({ ...cover, key: cover.id }, live)}
                    alt=""
                    className="aspect-square w-full rounded-xl object-cover"
                    fallback={
                      <span className="grid aspect-square w-full place-items-center rounded-xl bg-surface-2">
                        <span className="text-micro font-bold uppercase text-ink-4">
                          {cover.name.slice(0, 2)}
                        </span>
                      </span>
                    }
                  />
                  <span className="mt-1 block truncate text-2xs font-bold text-ink-1">
                    {cover.name}
                  </span>
                  <span className="block truncate text-2xs text-ink-4">
                    Your bookmark · opens {destinationLabel(cover.target)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-1">
        <WhyWasta compact />
      </div>

      <BookmarkSheet
        open={sheet}
        onClose={() => setSheet(false)}
        custom={custom}
        onChange={(list) => setCustom(list)}
      />
    </section>
  );
}

/**
 * THE SECTION MARK — the cover as identity and as its one named door.
 * A picture and a two-word label, exactly as the covers review asked, but
 * now labelling visible content instead of hiding it. The sub-shelf chips
 * sit beside the label: options above the browse, always (rule 3).
 */
function SectionMark({ cover, live, doorHref }) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <Link
        to={doorHref(cover)}
        aria-label={cover.heroLabel || `Open ${cover.label}`}
        data-testid={`bookmark-${cover.key}`}
        className="ds-focus flex min-w-0 items-center gap-2"
      >
        {cover.image === null ? (
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-700 text-white">
            <UserRound size={15} aria-hidden="true" />
          </span>
        ) : (
          <Media
            src={bookmarkImage(cover, cover.dynamicImage ? live : null)}
            alt=""
            className="h-8 w-8 shrink-0 rounded-lg object-cover"
            fallback={
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2">
                <span className="text-micro font-bold uppercase text-ink-4">
                  {cover.label.slice(0, 2)}
                </span>
              </span>
            }
          />
        )}
        <span className="truncate text-sm font-bold text-ink-1">{cover.label}</span>
      </Link>
        <span className="flex flex-wrap gap-1.5">
          {/* The Work cover's rows ARE its options — chips would repeat them. */}
          {cover.key !== "work" && cover.options.map((option) => (
          <Link
            key={option.to + option.label}
            to={option.to}
            className="rounded-full border border-edge-2 bg-surface-0 px-2.5 py-1 text-2xs font-semibold text-ink-3 transition-colors hover:border-brand-500 hover:text-brand-700"
          >
            {option.label}
          </Link>
        ))}
      </span>
    </header>
  );
}

/** ONE ROW — a destination that exists whether or not there is a count. */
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

/**
 * THE READER'S LIBRARY — the "+" by Your bookmarks. Author a cover from the
 * same doors and images the system uses, keep up to six, remove any. One
 * sheet, no ceremony.
 */
function BookmarkSheet({ open, onClose, custom, onChange }) {
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [image, setImage] = useState(IMAGE_CHOICES[0]);
  const [error, setError] = useState("");

  const save = () => {
    try {
      const cover = addCustomBookmark({ name, target, image });
      onChange([...custom, cover]);
      setName("");
      setTarget("");
      setError("");
      onClose();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Your bookmarks" size="md">
      <div className="space-y-4">
        {custom.length > 0 && (
          <ul className="space-y-2">
            {custom.map((cover) => (
              <li key={cover.id} className="flex items-center gap-3 rounded-xl border border-edge-1 px-3 py-2">
                <Media
                  src={photoUrl(cover.image)}
                  alt=""
                  className="h-10 w-10 rounded-lg object-cover"
                  fallback={<span className="block h-10 w-10 rounded-lg bg-surface-2" />}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-ink-1">{cover.name}</span>
                  <span className="block truncate text-2xs text-ink-4">{destinationLabel(cover.target)}</span>
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${cover.name}`}
                  onClick={() => {
                    removeCustomBookmark(cover.id);
                    onChange(custom.filter((item) => item.id !== cover.id));
                  }}
                  className="ds-focus grid h-8 w-8 place-items-center rounded-full text-ink-4 hover:bg-surface-2 hover:text-red-600"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="space-y-3 border-t border-edge-1 pt-3">
          <p className="text-micro font-bold uppercase tracking-[0.12em] text-ink-4">Add a bookmark</p>
          <Input
            label="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Two words at most"
            maxLength={20}
          />
          <Select
            label="Door"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            placeholder="Choose where it opens"
            options={DESTINATIONS.map((door) => ({ value: door.value, label: door.label }))}
          />
          <div>
            <p className="mb-1.5 text-2xs font-semibold text-ink-2">Cover</p>
            <div role="radiogroup" aria-label="Cover image" className="flex flex-wrap gap-1.5">
              {IMAGE_CHOICES.map((subject) => (
                <button
                  key={subject}
                  type="button"
                  role="radio"
                  aria-checked={image === subject}
                  aria-label={subject}
                  onClick={() => setImage(subject)}
                  className={`ds-focus overflow-hidden rounded-lg border-2 ${
                    image === subject ? "border-brand-600" : "border-transparent"
                  }`}
                >
                  <Media
                    src={photoUrl(subject)}
                    alt=""
                    className="h-11 w-11 object-cover"
                    fallback={<span className="block h-11 w-11 bg-surface-2" />}
                  />
                </button>
              ))}
            </div>
          </div>
          {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}
          <Button onClick={save} disabled={!name.trim() || !target}>Add bookmark</Button>
        </div>
      </div>
    </Modal>
  );
}
