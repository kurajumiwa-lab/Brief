import { useCallback, useMemo, useState } from "react";
import HomeHero from "@/components/home/HomeHero";
import AroundYouShelf from "@/components/home/AroundYouShelf";
import MeetNearbyCard from "@/components/home/MeetNearbyCard";
import IdentityStrip from "@/components/home/IdentityStrip";
import WeekBand from "@/components/home/WeekBand";
import QuickLaunch from "./QuickLaunch";
import LiveActivity from "./LiveActivity";
import AppWindowTile from "./AppWindowTile";
import ShelfHeader from "@/components/home/ShelfHeader";
import { WINDOWS } from "@/config/windows";

/**
 * WASTA HOME — THE DIGITAL DESKTOP.
 * ============================================================================
 *
 * The long-scrolling shelf journey is gone. Home is a compact desktop now:
 *
 *   01  GREETING & SEARCH   where you are, and the one search
 *   02  QUICK ACCESS        the six things people actually reach for
 *   03  MY WASTA DESKTOP    the eight windows — the product's whole map
 *   04  LIVE ACTIVITY       counts and what is moving, in status rows
 *   05  DISCOVER            around you: trade, deals, rounds, community
 *   06  MEET NEARBY         one banner, one action
 *
 * THE DEFINING EXPERIENCE. The eight windows are not cards linking deeper into
 * a website; they are application icons. Tapping one "opens" it — a window
 * frame with its own folders at /apps/:slug. Flexcil's organisation, Windows'
 * familiarity, Play Store's discovery and One UI's touch refinement, in one
 * Wasta desktop.
 *
 * WHAT LEFT HOME AND WHERE IT LIVES NOW (nothing was deleted):
 *
 *   · Category shelves → Marketplace window (its folders ARE the categories)
 *   · Wasta Editions shelf → the Editions window
 *   · Your week → still here, under Live Activity (dated and personal)
 *   · Identity strip → stays at the foot of Home: the share and the office
 *   · Counter, receipt scanner, town doors → the My Business, Rewards & Wallet
 *     and Community windows
 *
 * NO REPEATS. The one rule kept from the old journey: a record that is both
 * trade and neighbourhood talk appears once — the trade copy wins, because it
 * is the one that can be opened and acted on.
 *
 * The props are the contract TodayPage has always passed; every one of them
 * is real data from a real endpoint. Nothing here invents a count.
 */
export default function DesktopHome({
  name = "there",
  firstName,
  rank = null,
  region = null,
  happening = [],
  nearby = [],
  deals = [],
  community = [],
  attention = null,
  unread = 0,
  now = new Date(),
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
  // Accepted for contract compatibility with the old TodayView; the business
  // books they fed now live one tap away in the My Business window.
  identity = null,
  page = {},
  institution = null,
}) {
  // Typing on Home narrows what is already on the screen — same honest rule
  // as the old journey: no second feed, just the records loaded above.
  const [term, setTerm] = useState("");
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

  // NO REPEATS: the trade copy wins over the community copy of one record.
  const communityOnce = useMemo(() => {
    const seen = new Set(nearbyMatches.map((item) => `${item.kind}:${item.id}`));
    return communityMatches.filter((item) => {
      const key = `${item.kind}:${item.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [communityMatches, nearbyMatches]);

  // OPTIONAL ACTIVITY INDICATORS — the desktop badge a window may wear, only
  // where there is real data to show: the inbox's own counts and the offers
  // actually on the business shelf. No badge is ever decoration.
  const badges = useMemo(() => {
    const map = {};
    const waiting =
      (attention?.chats || 0) + (attention?.notifications || 0) + (attention?.waiting || 0);
    if (waiting > 0) map["my-wasta"] = waiting > 9 ? "9+" : waiting;
    const offers = page?.counts?.offers || 0;
    if (offers > 0) map["my-business"] = offers > 9 ? "9+" : offers;
    return map;
  }, [attention, page]);

  return (
    <div
      className="ds-stack mx-auto w-full max-w-5xl"
      data-intent={identity?.intent || undefined}
      data-testid="desktop-home"
    >
      {/* ── 01 · greeting, location, the one search ────────────────────── */}
      <HomeHero
        name={name}
        firstName={firstName}
        attention={attention || { chats: 0, notifications: unread, waiting: 0 }}
        unread={unread}
        term={term}
        onTermChange={setTerm}
        now={now}
      />

      {/* ── 02 · the fast lane ─────────────────────────────────────────── */}
      <QuickLaunch />

      {/* ── 03 · the desktop itself ────────────────────────────────────── */}
      <section aria-labelledby="desktop-heading" data-testid="wasta-desktop">
        <ShelfHeader
          id="desktop-heading"
          eyebrow="The desktop"
          title="Your Wasta desktop"
          sentence="Eight windows. Tap one to open it — every folder inside works."
        />
        <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
          {WINDOWS.map((win, index) => (
            <li key={win.slug}>
              <AppWindowTile window={win} index={index} badge={badges[win.slug] || null} />
            </li>
          ))}
        </ul>
      </section>

      {/* ── 04 · what is moving right now ──────────────────────────────── */}
      <LiveActivity
        nearby={nearbyMatches}
        attention={attention}
        taskData={taskData}
        deals={dealMatches}
        rank={rank}
        waiting={attention?.waiting || 0}
      />

      {/* The week band stays on Home: dated rounds, RSVPs and trade
          confirmations are live activity a person acts on, not browsing. */}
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

      {/* ── 05 · discover: everything local, under one heading ─────────── */}
      <AroundYouShelf
        eyebrow="Discover · local"
        nearby={nearbyMatches}
        deals={dealMatches}
        happening={happeningMatches}
        community={communityOnce}
        region={region}
      />

      {/* ── 06 · the people layer, with its privacy promise ────────────── */}
      <MeetNearbyCard activityCount={happening.length} />

      {/* ── and then, the person's own identity ────────────────────────── */}
      {/* Personal records sit below the public market — that ordering was
          right in the old journey and the desktop keeps it. One strip: the
          public page, the private office, and the one share that matters. */}
      <IdentityStrip name={name} page={page} institution={institution} />
    </div>
  );
}
