import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Plus, Store, Briefcase, UserRound, X } from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Modal from "@/components/ui/Modal";
import Media from "@/components/ui/Media";
import NearbyShelf from "@/components/home/NearbyShelf";
import HappeningShelf from "@/components/home/HappeningShelf";
import CommunityShelf from "@/components/home/CommunityShelf";
import FeaturedDealsShelf from "@/components/home/FeaturedDealsShelf";
import StatusCarousel from "@/components/status/StatusCarousel";
import IdentityStrip from "@/components/home/IdentityStrip";
import WeekBand from "@/components/home/WeekBand";
import EditionCard from "@/components/editions/EditionCard";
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
 * DISCOVERY BOOKMARKS — the living neighbourhood as a DVD collection menu.
 * ============================================================================
 *
 * The eight windows are Wasta's operating system. This is Wasta's living
 * neighbourhood — and it behaves like a collection of covers, not a column
 * of essays. A strip of mini bookmarks; one stage that opens whichever cover
 * is picked. Pick, don't read.
 *
 * What the review asked for is what this is:
 *
 *   · the verbose is gone — no section essay, no numbered headers, no blurbs;
 *     a cover is a picture and a two-word label (lib/discoveryBookmarks, rule 2);
 *   · picking a cover reveals its options without scrolling — the sub-shelf
 *     chips sit right under the cover's picture, above any browsing (rule 3);
 *   · pictures are function-linked and permanent: the same cover always opens
 *     the same door, except merch & services covers, which may wear the live
 *     item's own photograph and still open their one shelf (rule 1);
 *   · the reader can author their own covers from the same library of doors
 *     and images — the "+" on the strip (rule 5).
 *
 * The five lower-home rules still hold and still read here:
 *
 *   1. NO DUPLICATED NAVIGATION   every door steps aside to a shelf;
 *   2. NO EMPTY COUNTERS          a count appears only when something is real;
 *   3. ONE DISCOVERY FEED         offers, nearby things, community talk and
 *                                  stories are content in one flow;
 *   4. PERSONALISED               location, relevance and freshness first;
 *   5. PROGRESSIVE DISCLOSURE     covers first, taste second, the shelf after.
 *
 * Every shelf part below is the same tested component the home has used, in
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

  // THE COLLECTION — the system covers, then the reader's own.
  const [custom, setCustom] = useState(loadCustom);
  const [active, setActive] = useState("nearby");
  const [sheet, setSheet] = useState(false);

  const covers = useMemo(() => {
    const own = custom.map((cover) => ({
      ...cover,
      key: cover.id,
      label: cover.name,
      heroLabel: `Open ${cover.name}`,
      testId: `feed-custom-${cover.id}`,
      custom: true,
      options: [{ label: destinationLabel(cover.target), to: cover.target }],
    }));
    return [...SYSTEM_BOOKMARKS, ...own];
  }, [custom]);

  const current = covers.find((cover) => cover.key === active) || covers[0];
  const tabs = covers;
  const move = (delta) => {
    const index = tabs.findIndex((cover) => cover.key === current.key);
    const next = tabs[(index + delta + tabs.length) % tabs.length];
    setActive(next.key);
    document.getElementById(`bookmark-${next.key}`)?.focus();
  };

  // The one live image the merch & services cover may wear (rule 1).
  const live = nearby[0] || deals[0] || null;
  const currentTarget = current.key === "nearby" ? moreHref : current.target;

  return (
    <section aria-label="Discovery bookmarks" data-testid="discover-feed" className="space-y-4">
      {/* ── THE STRIP — mini covers. Pick, don't read. ─────────────────── */}
      <div className="flex items-start gap-2">
        <div
          role="tablist"
          aria-label="Discovery bookmarks"
          className="flex min-w-0 flex-1 gap-1.5"
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") { event.preventDefault(); move(1); }
            if (event.key === "ArrowLeft") { event.preventDefault(); move(-1); }
            if (event.key === "Home") { event.preventDefault(); setActive(tabs[0].key); }
            if (event.key === "End") { event.preventDefault(); setActive(tabs[tabs.length - 1].key); }
          }}
        >
          {tabs.map((cover) => (
            <button
              key={cover.key}
              id={`bookmark-${cover.key}`}
              role="tab"
              type="button"
              aria-selected={cover.key === current.key}
              tabIndex={cover.key === current.key ? 0 : -1}
              onClick={() => setActive(cover.key)}
              className="ds-focus min-w-0 flex-1"
              data-testid={`bookmark-${cover.key}`}
            >
              <span
                className={`block overflow-hidden rounded-xl border-2 transition-colors ${
                  cover.key === current.key ? "border-brand-600" : "border-transparent"
                }`}
              >
                {cover.image === null ? (
                  <span className="grid aspect-square w-full place-items-center bg-brand-700 text-white">
                    <UserRound size={18} aria-hidden="true" />
                  </span>
                ) : (
                  <Media
                    src={bookmarkImage(cover, cover.dynamicImage ? live : null)}
                    alt=""
                    className="aspect-square w-full object-cover"
                    fallback={
                      <span className="grid aspect-square w-full place-items-center bg-surface-2">
                        <span className="text-micro font-bold uppercase text-ink-4">
                          {cover.label.slice(0, 2)}
                        </span>
                      </span>
                    }
                  />
                )}
              </span>
              <span
                className={`mt-1 block truncate text-center text-[0.62rem] font-bold ${
                  cover.key === current.key ? "text-ink-1" : "text-ink-4"
                }`}
              >
                {cover.label}
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="Add a bookmark"
          data-testid="bookmark-add"
          onClick={() => setSheet(true)}
          className="ds-focus mt-0 grid h-[3.25rem] w-9 shrink-0 place-items-center rounded-xl border border-dashed border-edge-2 text-ink-4 hover:border-brand-500 hover:text-brand-700"
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>

      {/* ── THE STAGE — the picked cover: its picture, its options, then
              the taste. Options above the browse, always (rule 3). ────── */}
      <div role="tabpanel" aria-label={current.label} data-testid={current.testId}>
        {/* The picture IS the door: one image, one function (rule 1). */}
        <Link
          to={currentTarget}
          aria-label={current.heroLabel || `Open ${current.label}`}
          className="group relative block overflow-hidden rounded-2xl"
        >
          {current.key === "you" ? (
            <span className="flex aspect-[16/7] w-full items-center gap-3 bg-brand-700 px-5 text-white">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/15">
                <UserRound size={22} aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-display text-lg font-semibold">{name}</span>
                <span className="block truncate text-xs text-white/80">
                  {facts[0] || destinationLabel("/you")}
                </span>
              </span>
            </span>
          ) : (
            <>
              <Media
                src={bookmarkImage(current, current.dynamicImage ? live : null) || photoUrl(current.image)}
                alt=""
                className="aspect-[16/7] w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                fallback={<span className="block aspect-[16/7] w-full bg-surface-3" />}
              />
              <span
                className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent"
                aria-hidden="true"
              />
              {current.key === "nearby" && nearby.length > 0 && (
                <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-2xs font-bold text-ink-1">
                  {nearby.length} within reach
                </span>
              )}
              {current.key === "work" && workCount > 0 && (
                <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-2xs font-bold text-ink-1">
                  {workCount} open now
                </span>
              )}
              {current.key === "stories" && stories.length > 0 && (
                <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-2xs font-bold text-ink-1">
                  {stories.length} new
                </span>
              )}
              <span
                className="absolute bottom-2.5 right-2.5 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-ink-1"
                aria-hidden="true"
              >
                <ArrowRight size={15} />
              </span>
            </>
          )}
        </Link>

        {/* The options: the cover's implications to its sub-shelves. The
            Work cover trades chips for its two honest rows below — the rows
            are its options, richer than chips and just as immediate. */}
        {current.key !== "work" && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {current.options.map((option) => (
              <Link
                key={option.to + option.label}
                to={option.to}
                className="rounded-full border border-edge-2 bg-surface-0 px-3 py-1.5 text-xs font-semibold text-ink-2 transition-colors hover:border-brand-500 hover:text-brand-700"
              >
                {option.label}
              </Link>
            ))}
          </div>
        )}

        {/* The taste: real shelves, embedded, below the options. */}
        <div className="mt-3">
          {current.key === "nearby" && (
            <>
              <StatusCarousel scope={statusScope} />
              {hasLocal ? (
                <div className="mt-3 space-y-4">
                  <NearbyShelf items={nearby} region={region} embedded />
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
            </>
          )}

          {current.key === "events" && (
            <>
              {happening.length > 0 ? (
                <HappeningShelf items={happening} region={region} embedded />
              ) : (
                <div className="rounded-2xl border border-dashed border-edge-2 bg-surface-0 px-4 py-5">
                  <p className="text-sm font-bold text-ink-1">Nothing scheduled near you yet</p>
                  <p className="mt-1 text-2xs leading-relaxed text-ink-3">
                    A round starts with one person setting a time and a meeting place.
                  </p>
                  <Link to="/create" className="ds-cta mt-3 min-h-10 px-4 text-xs">Publish a round or event</Link>
                </div>
              )}
              <p className="mt-2.5 text-2xs text-ink-4">Nearest first. Nothing here is paid placement.</p>
            </>
          )}

          {current.key === "work" && (
            <div className="divide-y divide-edge-1 overflow-hidden rounded-2xl border border-edge-1 bg-surface-1">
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
          )}

          {current.key === "community" && (
            <>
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
            </>
          )}

          {current.key === "stories" && (
            stories.length > 0 ? (
              <ul className="grid grid-cols-3 gap-2.5">
                {stories.slice(0, 3).map((edition) => (
                  <li key={edition.id || edition.slug}>
                    <EditionCard edition={edition} />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-2xl border border-dashed border-edge-2 bg-surface-0 px-4 py-5">
                <p className="text-sm font-bold text-ink-1">No stories are out yet</p>
                <p className="mt-1 text-2xs leading-relaxed text-ink-3">
                  Wasta Editions publishes what people nearby write. Be the first voice.
                </p>
                <Link to="/editions/new" className="ds-cta mt-3 min-h-10 px-4 text-xs">Publish a story</Link>
              </div>
            )
          )}

          {current.key === "you" && (
            <div className="rounded-2xl border border-edge-1 bg-surface-1 p-4">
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
          )}

          {current.custom && (
            <p className="text-2xs text-ink-4">
              Your bookmark · opens {destinationLabel(current.target)}
            </p>
          )}
        </div>
      </div>

      <BookmarkSheet
        open={sheet}
        onClose={() => setSheet(false)}
        custom={custom}
        onChange={(list) => {
          setCustom(list);
          const newest = list[list.length - 1];
          if (newest) setActive(newest.id);
        }}
      />
    </section>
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
 * THE READER'S LIBRARY — the "+" on the strip. Author a cover from the same
 * doors and images the system uses, keep up to six, remove any. One sheet,
 * no ceremony.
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
