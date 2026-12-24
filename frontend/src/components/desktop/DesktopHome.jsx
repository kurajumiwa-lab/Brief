import { useCallback, useEffect, useMemo, useState } from "react";
import HomeHero from "@/components/home/HomeHero";
import PulseStrip from "@/components/body/PulseStrip";
import QuickLaunch from "./QuickLaunch";
import WorkspaceTile from "./WorkspaceTile";
import DiscoverFeed from "./DiscoverFeed";
import { WINDOWS } from "@/config/windows";
import { useReceiptStore } from "@/stores/receiptStore";
import { useAuthStore } from "@/stores/authStore";
import { receiptsAPI } from "@/lib/receiptsApi";
import { editionsAPI } from "@/lib/api";

/**
 * WASTA HOME — THE DIGITAL DESKTOP, AND THE LIVING NEIGHBOURHOOD.
 * ============================================================================
 *
 * Home has two identities now, and the line between them is the product:
 *
 *   UPPER — WASTA'S OPERATING SYSTEM (unified home, 2026-12-24)
 *     welcome · quick access (three) · the Wasta workspace (six compact
 *     tiles). Navigation architecture. Compact. It does not repeat itself.
 *     The workspace shows the six the redesign names; Wasta Editions is
 *     covered by the Stories section directly below and Profile lives in the
 *     fixed bottom navigation — the registry and every /apps route keep all
 *     eight windows exactly as they were.
 *
 *   LOWER — WASTA'S LIVING NEIGHBOURHOOD
 *     One editorial flow, nothing hidden under a cover: the network's stories
 *     lead it (editorial, product-linked and sponsored, each labelled where
 *     it is read), then near you, events, work, community and you — every
 *     movement visible on the scroll, wearing its cover as a section mark.
 *     Content, not dashboards.
 *
 * THE RULE THE FEED KEEPS: if a function already has a window, the feed never
 * rebuilds its dashboard underneath. The counters that used to live here —
 * messages, notifications, work, trades, offers, vouchers — are window BADGES
 * now, and a badge appears only when something real is behind it. Empty
 * counters are noise; the desktop shows activity, not zeros.
 *
 * WHAT LEFT THE LOWER HOME, AND WHERE IT WENT:
 *
 *   · live-activity rows  → badges on the windows they belong to
 *   · rank next-step card → setup prompt inside the My Wasta window
 *   · trades waiting      → notice inside the My Business window
 *   · meet nearby banner  → integrated into the Community block and window
 *   · your week band      → optional disclosure inside personal activity
 *
 * NO REPEATS. A record that is both trade and neighbourhood talk appears once
 * — the trade copy wins, because it is the one that can be opened and acted on.
 *
 * The props are the contract TodayPage has always passed; every one of them is
 * real data from a real endpoint. Nothing here invents a count.
 */
// The unified home's workspace, exactly as the redesign names it. Wasta
// Editions and My Wasta keep their registry entries and routes; the Stories
// section directly below carries the editions, and the bottom navigation
// carries Profile.
const HOME_WORKSPACE_SLUGS = [
  "marketplace", "around-you", "work-and-earn", "my-business", "community", "rewards-and-wallet",
];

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
  identity = null,
  page = {},
  institution = null,
}) {
  // The declutter (2026-12-24): the home search field is gone — search
  // lives once, on Explore — so the local needle is empty and the filter
  // below is the identity it honestly is.
  const needle = "";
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

  // ── Window badges: the counters, moved home to their windows ─────────────
  // Each badge answers "is anything waiting in there?" and vanishes at zero.
  const token = useAuthStore((s) => s.token);
  const vouchers = useReceiptStore((s) => s.vouchers);
  const setVouchers = useReceiptStore((s) => s.setVouchers);
  useEffect(() => {
    if (!token) return;
    receiptsAPI
      .vouchers()
      .then(({ data }) => setVouchers(data.vouchers || []))
      .catch(() => {});
  }, [token, setVouchers]);
  const vouchersReady = (vouchers || []).filter((voucher) => voucher.status === "issued").length;

  // Stories and local highlights: the network's published editions, two of
  // them, straight from the public feed. Real editions or no stories block
  // content — never invented ones.
  const [stories, setStories] = useState([]);
  useEffect(() => {
    editionsAPI
      .feed({ limit: 3 })
      .then(({ data }) => setStories((data.items || []).slice(0, 3)))
      .catch(() => {});
  }, []);
  const storiesMatches = useMemo(() => stories.filter(matches), [stories, matches]);

  const badges = useMemo(() => {
    const workCount = (taskData?.days || []).reduce(
      (sum, day) => sum + (day.available || 0),
      0,
    );
    const waiting = attention?.waiting || 0;
    const inbox = (attention?.chats || 0) + (attention?.notifications || 0);
    const offers = page?.counts?.offers || 0;
    const cap = (value) => (value > 9 ? "9+" : String(value));
    const map = {};
    if (dealMatches.length > 0) map.marketplace = cap(dealMatches.length);
    if (nearbyMatches.length > 0) map["around-you"] = cap(nearbyMatches.length);
    if (workCount > 0) map["work-and-earn"] = cap(workCount);
    if (waiting > 0) map["my-business"] = cap(waiting);
    else if (offers > 0) map["my-business"] = cap(offers);
    if (inbox > 0) map["my-wasta"] = cap(inbox);
    if (vouchersReady > 0) map["rewards-and-wallet"] = cap(vouchersReady);
    return map;
  }, [dealMatches.length, nearbyMatches.length, taskData, attention, page, vouchersReady]);

  // The six workspace tiles the redesign names, in its order. The registry
  // (WINDOWS) stays the single source of destinations — this is a home
  // presentation choice, not a new map.
  const workspaceTiles = HOME_WORKSPACE_SLUGS
    .map((slug) => WINDOWS.find((win) => win.slug === slug))
    .filter(Boolean);

  return (
    <div
      className="mx-auto w-full max-w-5xl space-y-5 sm:space-y-6"
      data-intent={identity?.intent || undefined}
      data-testid="desktop-home"
    >
      {/* ── UPPER · WASTA'S OPERATING SYSTEM ──────────────────────────── */}
      {/* 01 · the greeting, and nothing overhead (2026-12-24 declutter) */}
      <HomeHero
        name={name}
        firstName={firstName}
        attention={attention || { chats: 0, notifications: unread, waiting: 0 }}
        unread={unread}
        now={now}
      />

      {/* The heartbeat: what the heart is circulating right now. A single
          vitals line, not a shelf — and it renders nothing when the body is
          quiet (no empty counters). */}
      <div className="px-1 pb-2">
        <PulseStrip />
      </div>

      {/* 02 · the fast lane */}
      <QuickLaunch />

      {/* 04 · the Wasta workspace — compact application doors (the redesign's
          order and shape: a two-column grid of horizontal cards, the window's
          own colour, no caption repeating what the folder says inside). */}
      <section aria-labelledby="desktop-heading" data-testid="wasta-desktop">
        <h2
          id="desktop-heading"
          className="text-base font-bold tracking-tight text-ink-1 sm:text-lg"
        >
          Your Wasta workspace
        </h2>
        <ul className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {workspaceTiles.map((win) => (
            <li key={win.slug}>
              <WorkspaceTile window={win} badge={badges[win.slug] || null} />
            </li>
          ))}
        </ul>
      </section>

      {/* ── LOWER · WASTA'S LIVING NEIGHBOURHOOD ──────────────────────── */}
      <DiscoverFeed
        nearby={nearbyMatches}
        happening={happeningMatches}
        deals={dealMatches}
        community={communityOnce}
        region={region}
        name={name}
        page={page}
        institution={institution}
        rank={rank}
        stories={storiesMatches}
        workCount={(taskData?.days || []).reduce((sum, day) => sum + (day.available || 0), 0)}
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
  );
}
