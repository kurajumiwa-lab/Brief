import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, MapPin, Sparkles } from "lucide-react";
import { RankMark } from "@/components/identity/Rank";
import ReceiptScanCard from "@/components/receipts/ReceiptScanCard";
import TownDoors from "@/components/home/TownDoors";
import StreetDoor from "@/components/home/StreetDoor";
import WeekBand from "@/components/home/WeekBand";
import IdentityStrip from "@/components/home/IdentityStrip";
import CounterShelf from "@/components/home/CounterShelf";
import DiscoveryBand from "@/components/home/DiscoveryBand";
import AroundYouShelf from "@/components/home/AroundYouShelf";
import MeetNearbyCard from "@/components/home/MeetNearbyCard";
import WastaEditionsShelf from "@/components/home/WastaEditionsShelf";
import HomeHero from "@/components/home/HomeHero";

/**
 * HOME — SIX SHELVES IN ONE JOURNEY.
 *
 * The third design review's principle is "don't make Wasta smaller, make it
 * more organised". So Home is no longer a dashboard of nine unrelated blocks.
 * It is one journey, and every shelf is a numbered step along it:
 *
 *   01  WELCOME & SEARCH    where you are, and the one search
 *   02  EXPLORE WASTA       one large image, one way in
 *   03  SHOP BY CATEGORY    the ONLY category navigation on the page
 *   04  AROUND YOU          listings, deals, rounds and the neighbourhood,
 *                           under one heading instead of four
 *   05  MEET NEARBY         one compact banner, one action
 *   06  WASTA EDITIONS      editorial, deliberately below the fold
 *
 * What left Home, and why:
 *
 *   · THE QUICK-ACTIONS BLOCK. Seller and business shortcuts are management,
 *     not discovery. They live in the Business workspace, reached from Profile
 *     — the review's rule that a marketplace and a back office are different
 *     rooms, and a person should not have to walk past the stockroom to shop.
 *   · THE MARKETING DECK TOOLS. Editorial stays (shelf 06); "add your own deck"
 *     is a marketing task and belongs in the workspace with the rest.
 *   · TODAY'S BRIEFING. A second dashboard on a discovery page. The workspace
 *     carries it.
 *   · THE OPPORTUNITIES AND COMMUNITY SHELVES. They used to be sections of
 *     their own with their own headings. They are parts of shelf 04 now, so
 *     nearby content is in one place rather than scattered down the page.
 *
 * Below the six shelves, in order: the week band (what is actually on the
 * person's calendar), their own page and rank, their books, the receipt
 * scanner. Personal records below the public market — that ordering was right
 * and the review did not ask for it to change.
 */
export default function TodayView({
  accountId,
  identity = null,
  name = "there",
  firstName,
  rank,
  region,
  happening = [],
  nearby = [],
  deals = [],
  community = [],
  page = {},
  institution = null,
  attention,
  unread = 0,
  now = new Date(),
  // The week band. These arrived from the Inbox, which is now only Chats and
  // Notifications; the props are passed straight through so this stays a view.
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
  const [term, setTerm] = useState("");

  // Typing on Home narrows what is already on the screen. It does not invent
  // anything and it does not reach for a second feed: the records that are
  // loaded are the records that can match.
  const needle = term.trim().toLowerCase();
  const matches = useCallback(
    (item) =>
      !needle
      || `${item.title || ""} ${item.summary || ""} ${item.category || ""} ${item.location || ""}`
        .toLowerCase()
        .includes(needle),
    [needle],
  );

  const nearbyMatches = useMemo(() => nearby.filter(matches), [nearby, matches]);
  const happeningMatches = useMemo(() => happening.filter(matches), [happening, matches]);
  const communityMatches = useMemo(() => community.filter(matches), [community, matches]);
  const dealMatches = useMemo(
    () => deals.filter((deal) => matches({
      title: deal.title || deal.name,
      summary: deal.summary || deal.description,
      location: deal.location,
    })),
    [deals, matches],
  );

  // NO REPEATS. The review's rule is explicit: the same opportunity must not
  // appear twice on Home. Shelf 04 now holds four kinds of record in one place,
  // so the only way a repeat can happen is a record that is both trade and
  // neighbourhood talk. The trade copy wins — it is the one that can be opened
  // and acted on — and the community row is dropped.
  const communityOnce = useMemo(() => {
    const seen = new Set(nearbyMatches.map((item) => `${item.kind}:${item.id}`));
    return communityMatches.filter((item) => {
      const key = `${item.kind}:${item.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [communityMatches, nearbyMatches]);

  const intent = identity?.intent || null;

  return (
    <div className="ds-stack mx-auto w-full max-w-5xl" data-intent={intent || undefined}>
      {/* ── 1–3 · greeting, notifications, location, search ──────────────── */}
      <HomeHero
        name={name}
        firstName={firstName}
        attention={attention || { chats: 0, notifications: unread, waiting: 0 }}
        unread={unread}
        term={term}
        onTermChange={setTerm}
        now={now}
      />

      {/* ── 03 · the one category navigation ─────────────────────────────── */}
      <DiscoveryBand />

      {/* ── 04 · everything local, under one heading ─────────────────────── */}
      <AroundYouShelf
        nearby={nearbyMatches}
        deals={dealMatches}
        happening={happeningMatches}
        community={communityOnce}
        region={region}
      />

      {/* ── 05 · the people layer, with its privacy promise ──────────────── */}
      <MeetNearbyCard activityCount={happening.length} />

      {/* ── 06 · editorial, below the fold ───────────────────────────────── */}
      <WastaEditionsShelf key={accountId || "editions"} accountId={accountId} />

      {/* ── what is on this week ──────────────────────────────────────────
          Rounds, RSVPs, work and routines. Personal and dated, so it sits
          below the public market rather than in front of it. */}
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

      {/* ── and then, the person's own records ───────────────────────────── */}
      {/* Identity sits under discovery: one box, one share action, and the
          office the person belongs to. */}
      <IdentityStrip name={name} page={page} institution={institution} />

      {/* The one thing to do next */}
      {rank && rank.level < 5 ? (
        <section
          // The card is a *filled* surface: solid brand-600, not a gradient and
          // not a near-black. White on it measures 12.37:1 light and 4.69:1
          // dark, and the white/75–85 supporting text still clears 4.5:1 on
          // both — measured in src/test/contrast.test.js, not guessed.
          className="relative overflow-hidden rounded-2xl bg-brand-600 p-5 text-white shadow-sm sm:p-6"
          aria-labelledby="next-step"
        >
          <div className="relative">
            <div className="flex items-center justify-between gap-3">
              <p className="text-micro font-bold uppercase tracking-[0.14em] text-white/75">
                Next step · level {rank.level} of 5
              </p>
              <RankMark level={rank.level} className="[&>span]:bg-white/80" />
            </div>
            <h2 id="next-step" className="mt-2 text-lg font-extrabold leading-snug tracking-tight sm:text-xl">
              {rank.nextAction ? rank.nextAction.label : `Reach ${rank.next.label}`}
            </h2>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-white/85">
              {rank.nextAction
                ? rank.nextAction.detail
                : rank.next.blurb}
            </p>
            {rank.nextAction && (
              <Link
                to={rank.nextAction.to}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-brand-800 transition-colors hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-white/70 dark:text-brand-900"
              >
                {rank.nextAction.label}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            )}
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-brand-200 bg-brand-50 p-5 dark:border-brand-500/30 dark:bg-brand-500/10">
          <p className="flex items-center gap-2 text-sm font-extrabold text-brand-800 dark:text-brand-300">
            <Sparkles size={16} aria-hidden="true" />
            Confirmed by a third party
          </p>
          <p className="mt-1 text-xs leading-relaxed text-brand-800/80 dark:text-brand-200">
            Your institution or licence is on record. Keep the record current —
            an expired check returns you to the rung below.
          </p>
        </section>
      )}

      {/* Your own books. Settings & records used to be a small text link at
          the foot of another screen. */}
      <CounterShelf />

      {/* Receipts live in the feed, not behind a settings door: the value of a
          receipt is highest while the person is still in the shop. */}
      <ReceiptScanCard />

      {/* Feature doors stay available, but no longer compete with attention
          and live opportunities. One disclosure replaces two more cards; the
          destinations and the no-paid-placement promise are unchanged. */}
      <details
        data-testid="home-tools"
        className="group rounded-2xl border border-edge-1 bg-surface-1 px-4 py-3"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-xs font-bold text-ink-1 marker:hidden">
          More business tools
          <span aria-hidden="true" className="text-micro font-semibold text-ink-4 transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="mt-3 space-y-3 border-t border-edge-1 pt-3">
          <TownDoors />
          <StreetDoor />
          <p className="flex items-center justify-center gap-1.5 text-center text-micro text-ink-4">
            <MapPin size={11} aria-hidden="true" />
            Order is by proximity and record. Nothing here is paid placement.
          </p>
        </div>
      </details>
    </div>
  );
}
