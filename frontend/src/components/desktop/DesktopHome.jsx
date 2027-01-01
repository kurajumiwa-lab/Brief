import { useCallback, useEffect, useMemo, useState } from "react";
import HomeHero from "@/components/home/HomeHero";
import PulseStrip from "@/components/body/PulseStrip";
import QuickLaunch from "./QuickLaunch";
import AppWindowTile from "./AppWindowTile";
import DiscoverFeed from "./DiscoverFeed";
import StatusCarousel from "@/components/status/StatusCarousel";
import ShelfHeader from "@/components/home/ShelfHeader";
import { WINDOWS } from "@/config/windows";
import { useOutsideStore } from "@/stores/outsideStore";
import { REGION_SCOPE_RADIUS_KM, regionAnchor } from "@/config/regions";
import { useReceiptStore } from "@/stores/receiptStore";
import { useAuthStore } from "@/stores/authStore";
import { receiptsAPI } from "@/lib/receiptsApi";
import { magazineAPI } from "@/lib/api";

/**
 * WASTA HOME — THE DIGITAL DESKTOP, AND THE LIVING NEIGHBOURHOOD.
 * ============================================================================
 *
 * Home has two identities now, and the line between them is the product:
 *
 *   UPPER — WASTA'S OPERATING SYSTEM
 *     welcome · quick access · the status row (lifted here, 2027-01-01, so
 *     what nearby shops are saying today sits just above the desktop) ·
 *     the eight windows. Navigation architecture.
 *     Compact. It does not repeat itself.
 *     (The workspace went back to the person's own "older version" on
 *     2026-12-24 — the eight application tiles, exactly as they were. The
 *     lower feed keeps the unified order, further decluttered.)
 *
 *   LOWER — WASTA'S LIVING NEIGHBOURHOOD
 *     One editorial flow, nothing hidden under a cover: the network's
 *     magazine stories lead it (each labelled with its actual department),
 *     then near you, events, work, community and you — every movement visible
 *     on the scroll, wearing its cover as a section mark.
 *     Content, not dashboards. The shelves are wrapped in horizontal snap
 *     carousels, and merch for sale is not content here at all any more:
 *     goods, services, rentals, offers and runs live permanently on the
 *     discovery page — Near you carries only their doors (2027-01-01). The shelves are wrapped in horizontal snap
 *     carousels, and merch for sale is not content here at all any more:
 *     goods, services, rentals, offers and runs live permanently on the
 *     discovery page — Near you carries only their doors (2027-01-01).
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

  // The lower home reads the magazine's public feed. Magazine records are
  // Editions rows underneath, but attached seller/event/sponsored promotions
  // stay in the Editions product rather than being mislabeled as magazine
  // stories. Real records or the honest empty state — never invented ones.
  const [stories, setStories] = useState([]);
  useEffect(() => {
    magazineAPI
      .feed({ limit: 3 })
      .then(({ data }) => setStories((data.items || []).slice(0, 3)))
      .catch(() => {});
  }, []);
  const storiesMatches = useMemo(
    () => stories
      // Defense in depth at the composition boundary: an attached Editions
      // promotion has no magazine department/format and must never be
      // presented as a magazine story, even if a caller or mock supplies it.
      .filter((item) => item?.department && item?.format)
      .filter(matches),
    [stories, matches],
  );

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

  // The status row's scope: the person's own point when the device has
  // one, else their region's hub at the standard scope radius — the same
  // scope the row used to read from inside the Near-you block.
  const location = useOutsideStore((s) => s.location);
  const statusScope = location?.lat != null && location?.lng != null
    ? { lat: location.lat, lng: location.lng, radius_km: location.radius_km ?? 15 }
    : (() => {
      const hub = region ? regionAnchor(region) : null;
      return hub ? { lat: hub.lat, lng: hub.lng, radius_km: REGION_SCOPE_RADIUS_KM } : null;
    })();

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

      {/* 02b · the status row, lifted to the top (2027-01-01): what the
          shops around you are saying today sits just above the Wasta
          desktop, where the eye lands before any window — not halfway
          down the lower feed. It renders nothing when nobody nearby has
          posted and there is no account to post with. */}
      <StatusCarousel scope={statusScope} />

      {/* 03 · the desktop itself — the product's whole map. Back to the
          person's own "older version" (2026-12-24): eight application tiles,
          exactly as they were. */}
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
