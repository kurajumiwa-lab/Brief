import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { MapPin, ShieldCheck, Star, Store } from "lucide-react";
import { listingPrice } from "@/lib/categoryArt";
import { distanceShort } from "@/lib/distance";
import { invoicingAPI } from "@/lib/api";

/**
 * BUSINESSES NEAR YOU — business altitude for the home feed.
 *
 * The competitor's card proved the legibility: one screen, one argument —
 * near, alive, priced, act (`docs/market-read-gps-business-finders.md`). This
 * is that argument, carried honestly and closed inside the network:
 *
 *   WHO    the business, its area (place-identity without fiction)
 *   LIVE   nothing fabricated — the shop's own record is what shows
 *   PRICED the price floor of its real goods ("Goods from KSh 110") — the
 *          scan line a buyer reads first; every full price lives on the
 *          standard cards below, each record once (homeJourney)
 *   PROVEN ratings and confirmed trades BEFORE trust is needed — the chain
 *          their "No reviews yet" can only dead-end at
 *   ONE ACTION INTO THE NETWORK: open the shop. Never a leak out.
 *
 * Every number is a fact someone can act on (no page views), and the
 * "Tax-ready invoices" badge renders only when the seller's public tax
 * profile says so. It sits above the goods in the same movement: the card is
 * the argument, the standard listing cards below are the goods.
 */

const MAX_BUSINESSES = 3;

function groupByBusiness(items = []) {
  const map = new Map();
  for (const item of items) {
    const owner = item.owner || {};
    // an ownerless record is not a business — it stays at item altitude
    if (!owner.handle && !owner.business_name && !owner.name) continue;
    const key = owner.handle || owner.business_name || owner.name;
    if (!map.has(key)) {
      map.set(key, {
        key,
        owner,
        name: owner.business_name || owner.name || key,
        handle: owner.handle || null,
        area: null,
        distanceKm: null,
        items: [],
      });
    }
    const biz = map.get(key);
    biz.items.push(item);
    if (!biz.area && item.location) biz.area = item.location;
    if (biz.distanceKm == null && item.distance_km != null) biz.distanceKm = item.distance_km;
    // a later item with a fuller owner record wins (the trust line needs it)
    if (!biz.owner?.rating_count && owner.rating_count) biz.owner = owner;
  }
  return [...map.values()]
    .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name))
    .slice(0, MAX_BUSINESSES);
}

function trustLine(owner = {}) {
  const ratings = Number(owner.rating_count || 0);
  const trades =
    Number(owner.movements_completed || 0) + Number(owner.confirmed_trade_proofs || 0);
  if (ratings > 0) {
    return {
      icon: <Star size={12} className="text-amber-500" aria-hidden="true" />,
      text: `${Number(owner.rating_avg || 0).toFixed(1)} · ${ratings} ${ratings === 1 ? "review" : "reviews"}`,
    };
  }
  if (trades > 0) {
    return {
      icon: <ShieldCheck size={12} className="text-emerald-600" aria-hidden="true" />,
      text: `${trades} confirmed ${trades === 1 ? "trade" : "trades"}`,
    };
  }
  return { icon: <Star size={12} className="text-zinc-300" aria-hidden="true" />, text: "No reviews yet" };
}

/** The buyer's scan line: the honest floor of what this business sells for. */
function priceFloor(items = []) {
  const priced = items
    .map((item) => Number(item.price_kes))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (priced.length === 0) return null;
  return `Goods from ${listingPrice(Math.min(...priced))}`;
}

function TaxReadyChip({ vendorId }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!vendorId) return undefined;
    let alive = true;
    invoicingAPI
      .sellerBadge(vendorId)
      .then((res) => alive && setReady(Boolean(res.data?.invoicing)))
      .catch(() => alive && setReady(false));
    return () => {
      alive = false;
    };
  }, [vendorId]);
  if (!ready) return null;
  return (
    <span
      data-testid="tax-ready-chip"
      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-2xs font-semibold text-emerald-700"
    >
      Tax-ready invoices
    </span>
  );
}

function BusinessCard({ biz }) {
  const trust = trustLine(biz.owner);
  const floor = priceFloor(biz.items);
  const body = (
    <article
      data-testid="nearby-business-card"
      className="rounded-2xl border border-edge-1 bg-surface-1 p-3.5 transition-colors hover:border-edge-3"
    >
      <div className="flex items-start gap-2">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-3">
          <Store size={16} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="truncate text-sm font-bold text-ink-1">{biz.name}</h4>
          <p className="mt-0.5 flex items-center gap-1 text-2xs text-ink-3">
            <MapPin size={11} aria-hidden="true" />
            <span className="truncate">
              {biz.area || "Area not shared"}
              {biz.distanceKm != null && ` · ${distanceShort(biz.distanceKm, true)}`}
            </span>
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-2xs text-ink-3">
            <span className="inline-flex items-center gap-1">
              {trust.icon}
              <span>{trust.text}</span>
            </span>
            {floor && (
              <span className="font-semibold text-ink-2" data-testid="business-price-floor">
                {floor}
              </span>
            )}
            <TaxReadyChip vendorId={biz.owner?.id} />
          </p>
        </div>
      </div>

      <p className="mt-2 text-2xs font-semibold text-brand-600">
        Open the shop →
      </p>
    </article>
  );

  return biz.handle ? (
    <Link to={`/p/${biz.handle}`} data-testid="nearby-business-link" className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

export default function NearbyBusinesses({ items = [] }) {
  const businesses = useMemo(() => groupByBusiness(items), [items]);
  if (businesses.length === 0) return null;
  return (
    <div data-testid="nearby-businesses" aria-label="Businesses near you">
      <div className="flex items-center gap-1.5 px-1 text-2xs font-semibold uppercase tracking-[0.14em] text-ink-3">
        <Store size={12} aria-hidden="true" />
        Open near you
      </div>
      <div className="mt-2 space-y-2.5">
        {businesses.map((biz) => (
          <BusinessCard key={biz.key} biz={biz} />
        ))}
      </div>
    </div>
  );
}
