import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BadgePercent, KeyRound, Package, Plus, Store, Briefcase, UserRound, Wrench, X } from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Modal from "@/components/ui/Modal";
import Media from "@/components/ui/Media";
import HappeningShelf from "@/components/home/HappeningShelf";
import CommunityShelf from "@/components/home/CommunityShelf";
import WhyWasta from "@/components/home/WhyWasta";
import WeekBand from "@/components/home/WeekBand";
import DailyBriefCard from "@/components/digest/DailyBriefCard";
import BusinessPowerCard from "@/components/digest/BusinessPowerCard";
import DigestEditions from "@/components/digest/DigestEditions";
import SubmitStoryCard from "@/components/digest/SubmitStoryCard";
import WastaMagazineShelf from "@/components/magazine/WastaMagazineShelf";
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
import { regionPath } from "@/config/regions";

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
 *   MAGAZINE   published Wasta Magazine records lead the feed. Attached
 *              Editions promotions stay in their own product and reader.
 *   NEAR YOU   doors to the discovery page — goods, services, rentals and
 *              offers, with whatever real nearby count stands behind each.
 *              The merch itself lives on Explore permanently (2027-01-01);
 *              Home carries only the doors. (The status row lifted out of
 *              this block to just above the Wasta desktop the same day.)
 *   EVENTS     dated rounds and what's on
 *   WORK       the two honest destinations, counts or no counts
 *   COMMUNITY  the neighbourhood talk and the meet-nearby layer
 *   YOUR WEEK  the agenda, the tasks, the trade confirmations — slim, and
 *              only when it is real (identity and facts live in My Wasta)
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
export default function DiscoverFeed({
  nearby = [],
  happening = [],
  deals = [],
  community = [],
  region = null,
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

  // The week is OPTIONAL, and the declutter tightened what "something" means
  // (2026-12-24): a booked agenda, a real task, a load in flight, or an error
  // worth saying. "Nothing booked" with nothing else is a shell — and a shell
  // is an empty counter.
  const weekHasWork = (taskData?.days || []).some((day) => (day.available || 0) > 0);
  const hasWeek =
    agenda.length > 0 || agendaLoading || Boolean(agendaError) || weekHasWork;

  // THE MOVEMENTS — system covers as section marks, in the order the
  // neighbourhood moves. The story layer leads: that is the drift.
  const covers = useMemo(
    () => Object.fromEntries(SYSTEM_BOOKMARKS.map((cover) => [cover.key, cover])),
    [],
  );

  // THE READER'S OWN COLLECTION — authored covers, direct doors, no stage.
  const [custom, setCustom] = useState(loadCustom);
  const [sheet, setSheet] = useState(false);
  // The one live image a cover mark may wear (rule 1).
  const live = nearby[0] || deals[0] || null;
  const doorHref = (cover) => (cover.key === "nearby" ? moreHref : cover.target);

  // THE NEAR-YOU DOORS — merch moved permanently to the discovery page
  // (2027-01-01). Home keeps only the doors, addressed to the discovery
  // page's own section routes, each carrying whatever real nearby count
  // stands behind it. A count appears only when the feed actually carries
  // that kind — no empty counters on a door. Runs taking orders and
  // spotted deals likewise live on Explore and /offers, not here.
  const nearbyOfKind = (kinds) => nearby.filter((item) => kinds.includes(item?.kind)).length;
  const doors = [
    {
      key: "goods", icon: Package, tint: "bg-brand-50 text-brand-700",
      title: "Goods", blurb: "Goods for sale near you.",
      count: nearbyOfKind(["listing", "available"]), to: "/discover/goods",
    },
    {
      key: "services", icon: Wrench, tint: "bg-gold-50 text-gold-700",
      title: "Services", blurb: "People who do the work.",
      count: nearbyOfKind(["service", "provider"]), to: "/discover/services",
    },
    {
      key: "rentals", icon: KeyRound, tint: "bg-accent-50 text-accent-700",
      title: "Rentals", blurb: "Hire it for the round.",
      count: nearbyOfKind(["rental"]), to: "/discover/rentals",
    },
    {
      key: "offers", icon: BadgePercent, tint: "bg-brand-50 text-brand-700",
      title: "Offers", blurb: "Spotted deals on sale now.",
      count: deals.length, to: "/offers",
    },
  ];

  return (
    <section aria-label="Discovery feed" data-testid="discover-feed" className="space-y-6">
{/* ── WASTA MAGAZINE — Stories are absorbed into the publication ───── */}
      <section data-testid="feed-magazine-wrap" aria-label="Wasta Magazine" className="space-y-3">
        <WastaMagazineShelf items={stories} cover={covers.magazine} />
        <DailyBriefCard />
        <BusinessPowerCard />
      </section>

      {/* Condensed reads and the original story-submission desk stay in their
          own movement. They are not magazine cards and never re-label an
          Editions promotion as editorial magazine content. */}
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
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-edge-2 bg-surface-0 px-3.5 py-2.5">
              <p className="min-w-0 text-2xs leading-relaxed text-ink-3">
                <span className="font-bold text-ink-1">Nothing scheduled near you yet.</span>{" "}
                A round starts with one person setting a time and a meeting place.
              </p>
              <Link to="/create" className="shrink-0 text-2xs font-bold text-brand-700 dark:text-brand-300">Publish a round or event</Link>
            </div>
          )}
        </div>
      </section>

{/* ── NEAR YOU — doors only (2027-01-01). Merchandise for sale — goods,
    services, rentals, spotted offers, runs taking orders — lives
    permanently on the discovery page; Home carries the doors to it and
    whatever real nearby count stands behind each door. The status row
    that used to sit here lifted to just above the Wasta desktop. ── */}
      <section data-testid="feed-nearby" aria-label="Near you">
        <SectionMark cover={covers.nearby} live={live} doorHref={doorHref} />
        <div className="mt-2.5">
          <ul
            data-testid="nearby-doors"
            className="-mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 pb-2 no-scrollbar sm:-mx-1 sm:px-1"
          >
            {doors.map((door) => {
              const Icon = door.icon;
              return (
                <li key={door.key} className="w-44 shrink-0 snap-start sm:w-48">
                  <Link
                    to={door.to}
                    data-testid={`nearby-door-${door.key}`}
                    className="ds-focus flex h-full flex-col rounded-2xl border border-edge-1 bg-surface-1 p-3.5 shadow-sm transition-colors hover:border-brand-500"
                  >
                    <span className={`grid h-9 w-9 place-items-center rounded-xl ${door.tint}`}>
                      <Icon size={17} aria-hidden="true" />
                    </span>
                    <span className="mt-2.5 flex flex-wrap items-center gap-1.5 text-sm font-bold text-ink-1">
                      {door.title}
                      {door.count > 0 && (
                        <span className="rounded-full bg-accent-50 px-1.5 py-0.5 text-[0.62rem] font-bold text-accent-700">
                          {door.count} nearby
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 text-2xs leading-relaxed text-ink-3">{door.blurb}</span>
                    <span className="mt-2 inline-flex items-center gap-1 text-2xs font-bold text-brand-700 dark:text-brand-300">
                      Browse <ArrowRight size={12} aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {!hasLocal && (
            <div className="mt-2.5 rounded-xl border border-dashed border-edge-2 bg-surface-0 px-3.5 py-2.5">
              <p className="text-2xs leading-relaxed text-ink-3">
                <span className="font-bold text-ink-1">Nothing is listed {region ? `in ${region.name}` : "near you"} yet.</span>{" "}
                Be the first — a listing, a service, a round or a request all appear on Explore.
              </p>
              <div className="mt-1.5 flex flex-wrap gap-3">
                <Link to="/create" className="text-2xs font-bold text-brand-700 dark:text-brand-300">Publish something</Link>
                <Link to={moreHref} className="text-2xs font-bold text-ink-3">Look further out</Link>
              </div>
            </div>
          )}
          <p className="mt-2.5 text-2xs text-ink-4" data-testid="around-you-disclosure">
            Nearest first on Explore. Nothing here is paid placement.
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

      {/* ── YOUR WEEK — slim, and only when it is real (declutter, 2026-12-24).
          The identity card, the level facts and the My Wasta / Saved / Inbox
          chips that used to live here duplicated the desktop tile directly
          above and the bottom navigation below — one destination, one door.
          What genuinely lives here is the week: the agenda, the tasks, the
          trade confirmations. When there is none of that, this movement does
          not render at all — no empty shell. ──────────────────────────── */}
      {hasWeek && (
      <section data-testid="feed-you" aria-label="Your week">
          {(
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
      </section>
      )}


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
  // NO DUPLICATED NAVIGATION (declutter, 2026-12-24): a chip that opens the
  // same destination as the cover's own door is a repeat — "The network",
  // "What's on", "Groups" all simply re-opened the link beside them. The
  // door stays; the echo goes.
  const options = cover.options.filter((option) => option.to !== doorHref(cover));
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
          {/* The Work cover's rows and the Near-you door tiles ARE their
              options — chips would repeat the very doors under the mark. */}
          {!["work", "nearby"].includes(cover.key) && options.map((option) => (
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
