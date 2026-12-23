import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowDownToLine, CalendarClock, FileText, Globe, HeartHandshake, MapPin,
  MessageSquare, Package, Pencil, Plug, Scale, ShieldCheck, Trash2, Truck,
} from "lucide-react";
import Avatar from "@/components/ui/Avatar";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Breadcrumbs from "@/components/ui/Breadcrumbs";
import QuantityStepper from "@/components/ui/QuantityStepper";
import Textarea from "@/components/ui/Textarea";
import Input from "@/components/ui/Input";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton, { SkeletonText } from "@/components/ui/Skeleton";
import { toast } from "@/components/ui/Toast";
import ListingTerms from "@/components/listings/ListingTerms";
import PriceContext from "@/components/listings/PriceContext";
import CorridorPriceGap from "@/components/listings/CorridorPriceGap";
import CorridorArrival from "@/components/listings/CorridorArrival";
import QualityBadge from "@/components/stock/QualityBadge";
import ProductGallery from "@/components/stock/ProductGallery";
import StockCard from "@/components/stock/StockCard";
import SourceDialog from "@/components/stock/SourceDialog";
import { ReliabilityMeter, TrustRow } from "@/components/trust/TrustSignals";
import { TrustFacts } from "@/components/trust/TrustBadges";
import ReviewBreakdown from "@/components/reviews/ReviewBreakdown";
import MoreFromCounter from "@/components/listings/MoreFromCounter";
import AlsoSourced from "@/components/listings/AlsoSourced";
import ShopStatuses from "@/components/status/ShopStatuses";
import { useAuthStore } from "@/stores/authStore";
import { useChatStore } from "@/stores/chatStore";
import { useStockStore } from "@/stores/stockStore";
import { outsideAPI, shopReviewsAPI, stockAPI, vendorAPI, apiError } from "@/lib/api";
import { currency, num, relativeTime, shortDate } from "@/lib/formatters";
import { numOrNull } from "@/lib/utils";
import { QUALITY_STATUSES } from "@/config/constants";

/* ═══════════════════════════════════════════════════════════════════════════
   LISTING — the page the product never had.
   ---------------------------------------------------------------------------
   WHAT CHANGED   Sourcing used to happen in a modal launched from a card. It
                  now has a canonical, linkable page: `/listing/:id`.
   WHY            This is the highest-intent moment in the whole product and it
                  had no room for the evidence a buyer needs (provenance, the
                  supplier's record, alternatives, terms) and no URL to share.
   PRESERVED      The modal still exists and is still used from cards and
                  shelves. This page calls the SAME endpoint with the SAME
                  payload: POST /stock/{id}/source { quantity, proposed_price,
                  notes }. The state machine it starts is untouched.
   ═══════════════════════════════════════════════════════════════════════════ */

export default function ListingPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const me = useAuthStore((s) => s.vendor);
  const sourceStock = useStockStore((s) => s.source);
  const openDeal = useChatStore((s) => s.openDeal);
  const openDirect = useChatStore((s) => s.openDirect);

  const [item, setItem] = useState(null);
  const [vendor, setVendor] = useState(null);
  const [alternatives, setAlternatives] = useState([]);
  const [error, setError] = useState("");
  const [sourcingAlt, setSourcingAlt] = useState(null);

  // order panel
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [shopReviews, setShopReviews] = useState(null);
  const [moreFromShop, setMoreFromShop] = useState([]);
  const [alsoSourced, setAlsoSourced] = useState([]);

  const load = useCallback(async () => {
    setError("");
    setItem(null);
    setShopReviews(null);
    setMoreFromShop([]);
    setAlsoSourced([]);
    try {
      const { data } = await stockAPI.get(id);
      setItem(data);
      setQuantity(data.min_order_quantity || 1);
      vendorAPI
        .byHandle(data.vendor_handle)
        .then((r) => setVendor(r.data))
        .catch(() => {});
      stockAPI
        .alternatives(id, 8)
        .then((r) => setAlternatives(r.data.filter((a) => a.id !== id)))
        .catch(() => setAlternatives([]));
      // The seller's published reviews — public read, and the same rows the
      // rating average is built from, so the breakdown cannot drift from it.
      if (typeof shopReviewsAPI?.read === "function" && data.vendor_id) {
        shopReviewsAPI
          .read(data.vendor_id)
          .then((r) => setShopReviews(r.data))
          .catch(() => setShopReviews(null));
      }
      // Swatches, the honest kind: this counter's other lines in the same
      // category. Each option is its own listing — no variant is invented.
      if (typeof stockAPI?.network === "function" && data.vendor_handle && data.category) {
        stockAPI
          .network({ vendor_handle: data.vendor_handle, category: data.category, limit: 12 })
          .then((r) => setMoreFromShop((r.data || []).filter((line) => line.id !== id).slice(0, 8)))
          .catch(() => setMoreFromShop([]));
      }
      // The shared buyer set: lines the same buyers actually sourced, from
      // received movements only — never from a click or a view.
      if (typeof stockAPI?.alsoSourced === "function") {
        stockAPI
          .alsoSourced(id)
          .then((r) => setAlsoSourced(r.data || []))
          .catch(() => setAlsoSourced([]));
      }
    } catch (e) {
      setError(apiError(e, "That listing is not available"));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const own = !!item && me?.vendor_handle === item.vendor_handle;

  const removeListing = async () => {
    if (!item || !window.confirm("Remove this line from the network? Buyers stop seeing it; past sourcing requests keep their history.")) return;
    setBusy(true);
    try {
      await outsideAPI.remove("listing", item.id);
      toast.success("Removed from the network");
      navigate("/regions");
    } catch (err) {
      toast.error(apiError(err, "Could not remove this listing."));
    } finally {
      setBusy(false);
    }
  };
  const available = item?.quantity_available ?? 0;
  const min = item?.min_order_quantity || 1;
  const out = available < min;
  const unit = price !== "" ? Number(price) : (item?.wholesale_price ?? item?.unit_price ?? null);
  const total = useMemo(() => unit == null ? null : Number(quantity || 0) * Number(unit), [quantity, unit]);
  const qualityMeta = QUALITY_STATUSES.find((q) => q.value === item?.quality_status);

  const submit = async (e) => {
    e.preventDefault();
    if (!item || out || busy) return;
    if (unit == null || !Number.isFinite(unit) || unit < 0) { toast.error("Ask the supplier for a price or enter a proposed unit price first."); return; }
    setBusy(true);
    try {
      await sourceStock(item.id, {
        quantity: Number(quantity),
        proposed_price: numOrNull(price),
        notes: notes.trim() || null,
      });
      toast.success(`Request sent to @${item.vendor_handle}`);
      navigate("/orders?direction=incoming");
    } catch (err) {
      toast.error(apiError(err, "Couldn't create the sourcing request"));
    } finally {
      setBusy(false);
    }
  };

  const message = async (draftText) => {
    try {
      const roomId = await openDirect(item.vendor_id);
      navigate(
        `/chat?room=${roomId}`,
        draftText ? { state: { opportunityDraft: { roomId, text: draftText } } } : undefined,
      );
    } catch (e) {
      toast.error(apiError(e, "Couldn't open a direct room"));
    }
  };

  const negotiate = async () => {
    try {
      navigate(`/chat?room=${await openDeal(item.id)}`);
    } catch (e) {
      toast.error(apiError(e, "Couldn't open a deal room"));
    }
  };

  if (error) {
    return (
      <ErrorState
        title="Listing unavailable"
        description={error}
        action={
          <Button size="sm" onClick={() => navigate("/browse")}>
            Back to browse
          </Button>
        }
      />
    );
  }

  if (!item) return <ListingSkeleton />;

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Home", to: "/" },
          { label: "Browse", to: "/browse" },
          ...(item.category ? [{ label: item.category, to: `/browse?category=${encodeURIComponent(item.category)}` }] : []),
          { label: item.name },
        ]}
      />

      <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem] gap-6 items-start">
        {/* ══ left: the evidence ══════════════════════════════════════ */}
        <div className="space-y-6 min-w-0">
          <header className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <QualityBadge status={item.quality_status} showUnverified />
              {item.source === "pos_sync" && (
                <Badge variant="blue" size="sm">
                  <Plug size={11} aria-hidden="true" /> Live from till
                </Badge>
              )}
              {out && (
                <Badge variant="red" size="sm">
                  {available <= 0 ? "Sold out" : "Below minimum order"}
                </Badge>
              )}
            </div>
            <h1 className="text-3xl font-bold text-ink-1 tracking-tight text-balance">{item.name}</h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-ink-4">
              {item.category && <span className="font-semibold uppercase tracking-[0.08em]">{item.category}</span>}
              {item.sku && <span className="font-mono">SKU {item.sku}</span>}
              {item.updated_at && <span>restated {relativeTime(item.updated_at)}</span>}
            </div>
          </header>

          <ProductGallery images={item.images} name={item.name} category={item.category} />

          {item.description && <p className="text-sm text-ink-2 leading-relaxed max-w-2xl text-pretty">{item.description}</p>}

          {/* facts */}
          <section aria-labelledby="facts-heading">
            <h2 id="facts-heading" className="text-lg font-bold text-ink-1 mb-3">
              The line, in numbers
            </h2>
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Fact label="Available now" value={num(available)} sub={item.unit_of_measure || "units"} tone={out ? "red" : "default"} />
              <Fact label="Reserved" value={num(item.quantity_reserved || 0)} sub="held by open requests" />
              <Fact label="Minimum order" value={num(min)} sub={item.unit_of_measure || "units"} />
              <Fact
                label="Wholesale"
                value={item.wholesale_price != null ? currency(item.wholesale_price) : "—"}
                sub={item.wholesale_price != null ? "bulk rate" : "not stated"}
              />
            </dl>
            <p className="mt-2 text-micro text-ink-4">
              Available is in-stock minus everything currently reserved by pending requests — it is what can actually ship.
            </p>
          </section>

          {/* listing details — declared fields only; a blank is simply not shown */}
          {(item.category || item.subcategory || item.unit_of_measure || item.created_at) && (
            <section aria-labelledby="details-heading" data-testid="listing-details">
              <h2 id="details-heading" className="text-lg font-bold text-ink-1 mb-3">
                Listing details
              </h2>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {item.category && <Fact label="Category" value={item.category} />}
                {item.subcategory && <Fact label="Kind" value={item.subcategory} />}
                {item.unit_of_measure && <Fact label="Sold in" value={item.unit_of_measure} />}
                {item.created_at && <Fact label="Listed" value={shortDate(item.created_at)} />}
              </dl>
            </section>
          )}

          {/* provenance */}
          <section aria-labelledby="prov-heading" className="rounded-2xl border border-edge-1 bg-surface-1 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="prov-heading" className="text-lg font-bold text-ink-1">
                  Provenance
                </h2>
                <p className="text-2xs text-ink-3 mt-0.5">{qualityMeta?.hint || "No provenance on file"}</p>
              </div>
              <QualityBadge status={item.quality_status} showUnverified size="md" />
            </div>
            {item.batch_number || item.origin_country || item.expiry_date || item.spec_sheet_url ? (
              <dl className="mt-4 grid sm:grid-cols-2 gap-x-6 gap-y-3">
                {item.batch_number && <Row icon={Package} label="Batch / lot" value={item.batch_number} mono />}
                {item.origin_country && <Row icon={Globe} label="Origin" value={item.origin_country} />}
                {item.expiry_date && (
                  <Row
                    icon={CalendarClock}
                    label="Expires"
                    value={shortDate(item.expiry_date)}
                    danger={new Date(item.expiry_date) < Date.now()}
                  />
                )}
                {item.verified_at && <Row icon={ShieldCheck} label="Verified" value={relativeTime(item.verified_at)} />}
                {item.spec_sheet_url && (
                  <div className="sm:col-span-2">
                    <a
                      href={item.spec_sheet_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 dark:text-brand-400 hover:underline"
                    >
                      <FileText size={14} aria-hidden="true" /> Open the spec sheet
                    </a>
                  </div>
                )}
              </dl>
            ) : (
              <p className="mt-4 text-xs text-ink-4">
                This vendor has not declared a batch, origin or expiry for this line. Nothing is hidden — there is simply nothing on file.
              </p>
            )}
          </section>

          {item.tags?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {item.tags.map((t) => (
                <Link key={t} to={`/browse?search=${encodeURIComponent(t)}`}>
                  <Badge variant="outline" size="md">
                    {t}
                  </Badge>
                </Link>
              ))}
            </div>
          )}

          {/* alternatives — the compare mechanic, inline */}
          <MoreFromCounter
            className="mt-2"
            items={moreFromShop}
            category={item.category}
            shopName={item.vendor_business}
          />

          <AlsoSourced className="mt-2" items={alsoSourced} />

          <section aria-labelledby="alt-heading">
            <div className="flex items-end justify-between gap-3 mb-3">
              <div>
                <h2 id="alt-heading" className="text-lg font-bold text-ink-1 inline-flex items-center gap-2">
                  <Scale size={18} className="text-ink-4" aria-hidden="true" /> Compare alternatives
                </h2>
                <p className="text-2xs text-ink-3 mt-0.5">
                  Same category, from other vendors, cheapest network price first — the mechanic that makes a second supplier worth having.
                </p>
              </div>
            </div>
            {alternatives.length === 0 ? (
              <p className="text-xs text-ink-4 rounded-2xl border border-edge-1 bg-surface-1 p-5">
                Nobody else on the network is showing this category right now. That is a gap, not an error.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {alternatives.slice(0, 6).map((alt) => (
                  <StockCard key={alt.id} item={alt} mode="network" onSource={setSourcingAlt} />
                ))}
              </div>
            )}
          </section>
        </div>

        {/* ══ right: the order panel ══════════════════════════════════ */}
        <aside className="lg:sticky lg:top-[calc(var(--header-h)+var(--rail-h)+1rem)] space-y-4">
          <div className="rounded-2xl border border-edge-1 bg-surface-0 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-edge-1">
              <p className="text-micro uppercase tracking-[0.1em] font-bold text-ink-4">
                {item.unit_price != null ? "Business's stated price" : item.wholesale_price != null ? "Wholesale price" : "No price stated"}
              </p>
              <p className="mt-1 flex items-baseline gap-1.5">
                <span className="text-3xl font-bold text-ink-1 tabular-nums">
                  {item.unit_price != null ? currency(item.unit_price) : item.wholesale_price != null ? currency(item.wholesale_price) : "Ask"}
                </span>
                <span className="text-xs text-ink-4 font-medium">/ {item.unit_of_measure || "unit"}</span>
              </p>
              {item.updated_at && <p className="mt-1 text-micro text-ink-4">stated {relativeTime(item.updated_at)} · never a computed market price</p>}
              {/* Where this price sits — real listings only (docs/market-read-sharkninja.md P1). */}
              <PriceContext item={item} alternatives={alternatives} />
              <CorridorPriceGap className="mt-3" item={item} sellerPlace={vendor?.physical_location} />
              {/* When the goods can travel to you — the run IS the logistics
                  (docs/market-read-sharkninja.md, roadmap 1). Silent when no
                  run is taking orders for the buyer's corridor. */}
              <CorridorArrival className="mt-3" />
            </div>

            {own ? (
              <div className="p-5 space-y-3">
                <p className="text-xs text-ink-3">This is your own line. The network sees it {item.visible_to_network ? "right now" : "only when you make it visible"}.</p>
                <Button fullWidth icon={Pencil} onClick={() => navigate("/stock")}>
                  Manage on my shelf
                </Button>
                <Button fullWidth variant="dangerGhost" icon={Trash2} data-testid="listing-remove" onClick={removeListing}>
                  Remove from the network
                </Button>
              </div>
            ) : (
              <form onSubmit={submit} className="p-5 space-y-4">
                <div><p className="text-micro font-bold uppercase tracking-wider text-brand-700">Your order request</p><h2 className="mt-1 text-lg font-bold text-ink-1">Choose quantity</h2><p className="text-xs text-ink-3">The supplier confirms your request first. Choose pickup or request delivery on the order page.</p></div>
                <div>
                  <label htmlFor="qty" className="block text-2xs font-semibold text-ink-2 mb-1.5">
                    How much do you need?
                  </label>
                  <QuantityStepper
                    id="qty"
                    value={Number(quantity) || min}
                    onChange={setQuantity}
                    min={min}
                    max={Math.max(min, available)}
                    unit={item.unit_of_measure}
                    disabled={out}
                    className="w-full"
                  />
                  <p className="mt-1.5 text-micro text-ink-4">
                    min {num(min)} · {num(available)} available
                  </p>
                </div>

                <details className="rounded-xl border border-edge-1 bg-surface-1 p-3" open={item.unit_price == null && item.wholesale_price == null ? true : undefined}>
                  <summary className="cursor-pointer text-xs font-bold text-ink-2">Price proposal &amp; note <span className="font-normal text-ink-4">(optional if price is shown)</span></summary>
                  <div className="mt-3 space-y-3"><Input label="Counter-offer per unit" type="number" min="0" step="any" prefix="KES" value={price} onChange={(e) => setPrice(e.target.value)} hint="Leave blank to use the supplier’s price. If none is shown, ask the supplier and enter an agreed price." disabled={out} />
                  <Textarea label="Note for the supplier (optional)" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything the supplier should know?" disabled={out} /></div>
                </details>

                <div className="flex items-center justify-between rounded-xl bg-surface-2 px-3.5 py-3">
                  <span className="text-2xs font-semibold text-ink-3">Estimated product total<br /><span className="font-normal">Delivery, fees and bulk discounts not included</span></span>
                  <output className="text-base font-bold text-ink-1 tabular-nums">{total == null ? "Price needed" : currency(total)}</output>
                </div>

                <Button type="submit" size="lg" fullWidth icon={ArrowDownToLine} loading={busy} disabled={out}>
                  {out ? (available <= 0 ? "Sold out" : "Below minimum order") : "Send sourcing request"}
                </Button>
                <Button type="button" size="lg" variant="secondary" fullWidth icon={HeartHandshake} onClick={negotiate}>
                  Negotiate in a deal room
                </Button>
                <p className="text-micro text-ink-4 leading-relaxed">
                  Sending a request reserves {num(Number(quantity) || min)} {item.unit_of_measure || "units"} on their shelf until they confirm
                  or the hold expires. This is a request, not a payment. Pickup or delivery is confirmed later.
                </p>
              </form>
            )}
          </div>

          {/* What comes with it — the point-of-sale trust block. Declared
              terms only; the invoice line is registry-backed
              (docs/market-read-sharkninja.md). */}
          <ListingTerms
            item={item}
            onAskInvoice={
              own
                ? undefined
                : () => message("Please include a KRA-compliant tax invoice with this purchase.")
            }
          />

          {/* the supplier */}
          <div className="rounded-2xl border border-edge-1 bg-surface-0 shadow-xs p-5">
            <div className="flex items-start gap-3">
              <Link to={`/@${item.vendor_handle}`}>
                <Avatar name={item.vendor_business} size="md" />
              </Link>
              <div className="min-w-0 flex-1">
                <Link to={`/@${item.vendor_handle}`} className="block text-sm font-semibold text-ink-1 hover:underline underline-offset-2 truncate">
                  {item.vendor_business}
                </Link>
                <p className="text-2xs text-ink-4 font-mono truncate">@{item.vendor_handle}</p>
              </div>
            </div>

            <div className="mt-3">
              <TrustRow
                vendor={{
                  fulfillment_rate: item.vendor_fulfillment_rate,
                  movements_completed: vendor?.movements_completed,
                  is_patron: item.vendor_is_patron,
                  is_verified: vendor?.is_verified,
                  has_pos_connected: item.source === "pos_sync",
                }}
              />
            </div>

            {/* THE FULL, HONEST LIST. The card shows one signal; this page has
                room for every true one, and shows none when there is nothing
                true to say. Ratings and response rates are deliberately absent
                — see TRUST_GAPS in TrustBadges. */}
            <TrustFacts
              className="mt-3"
              owner={{
                ...vendor,
                handle: item.vendor_handle,
                name: item.vendor_business,
                movements_completed: vendor?.movements_completed,
                confirmed_trade_proofs: vendor?.confirmed_trade_proofs,
                is_verified: vendor?.is_verified,
                rating_avg: shopReviews?.shop?.rating_avg ?? null,
                rating_count: shopReviews?.shop?.rating_count ?? 0,
              }}
            />

            <ReliabilityMeter
              className="mt-4"
              rate={item.vendor_fulfillment_rate}
              completed={vendor?.movements_completed ?? vendor?.total_supplied}
            />

            <ReviewBreakdown className="mt-4" data={shopReviews} handle={item.vendor_handle} />

            {/* The shop's own voice: what it has live and pinned. Silent when
                it has said nothing — never an empty status wall. */}
            {item.vendor_handle && (
              <div className="mt-4">
                <ShopStatuses handle={item.vendor_handle} />
              </div>
            )}

            {vendor?.physical_location && (
              <p className="mt-3 inline-flex items-center gap-1.5 text-2xs text-ink-3">
                <MapPin size={13} aria-hidden="true" /> {vendor.physical_location}
              </p>
            )}

            {!own && (
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button size="sm" variant="secondary" icon={MessageSquare} onClick={message}>
                  Message
                </Button>
                <Button size="sm" variant="secondary" onClick={() => navigate(`/@${item.vendor_handle}`)}>
                  Shop front
                </Button>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-edge-1 bg-surface-1 p-4">
            <h2 className="text-2xs font-bold text-ink-1 inline-flex items-center gap-1.5">
              <Truck size={14} className="text-ink-4" aria-hidden="true" /> How the order runs
            </h2>
            <ol className="mt-2.5 space-y-1.5 text-micro text-ink-3">
              {["You request — stock is reserved", "Supplier confirms", "Supplier ships", "You mark it received"].map((step, i) => (
                <li key={step} className="flex gap-2">
                  <span className="w-4 h-4 shrink-0 rounded-full bg-surface-3 text-ink-2 grid place-items-center font-bold text-[0.5625rem]">
                    {i + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
            <p className="mt-2.5 text-micro text-ink-4">Only a received movement scores either side.</p>
          </div>
        </aside>
      </div>

      <SourceDialog item={sourcingAlt} open={!!sourcingAlt} onClose={() => setSourcingAlt(null)} onDone={() => navigate("/orders")} />
    </div>
  );
}

function Fact({ label, value, sub, tone = "default" }) {
  return (
    <div className="rounded-xl border border-edge-1 bg-surface-1 px-3.5 py-3">
      <dt className="text-micro uppercase tracking-[0.1em] font-bold text-ink-4">{label}</dt>
      <dd className={tone === "red" ? "text-xl font-bold text-red-600 dark:text-red-400 tabular-nums mt-1" : "text-xl font-bold text-ink-1 tabular-nums mt-1"}>
        {value}
      </dd>
      {sub && <p className="text-micro text-ink-4">{sub}</p>}
    </div>
  );
}

function Row({ icon: Icon, label, value, mono, danger }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon size={15} className="text-ink-4 mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <dt className="text-micro uppercase tracking-[0.1em] font-bold text-ink-4">{label}</dt>
        <dd className={`text-xs font-semibold ${danger ? "text-red-600 dark:text-red-400" : "text-ink-1"} ${mono ? "font-mono" : ""}`}>{value}</dd>
      </div>
    </div>
  );
}

function ListingSkeleton() {
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem] gap-6" role="status" aria-label="Loading listing">
      <div className="space-y-5">
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-64 w-full" rounded="rounded-2xl" />
        <SkeletonText lines={3} />
        <div className="grid grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20" rounded="rounded-xl" />
          ))}
        </div>
      </div>
      <div className="space-y-4">
        <Skeleton className="h-80 w-full" rounded="rounded-2xl" />
        <Skeleton className="h-44 w-full" rounded="rounded-2xl" />
      </div>
    </div>
  );
}
