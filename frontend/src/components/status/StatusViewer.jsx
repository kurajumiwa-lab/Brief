import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, MapPin, PackageX, Pin, Star, X } from "lucide-react";
import FollowButton from "@/components/business/FollowButton";
import { statusesAPI } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { cn, initials } from "@/lib/utils";
import {
  STATUS_DWELL_MS, postedAt, purposeLabel, statusPrice, statusSaving, timeLeft,
} from "@/config/statuses";

/**
 * THE STATUS, FULL SCREEN — the row you tap, opened.
 *
 * One shop's statuses, oldest first, each on screen for a few seconds: the
 * shape people already know from WhatsApp and Facebook. Tap the right half
 * for the next one, the left half for the one before, Escape to close.
 *
 * Two things are recorded, both quietly and neither by name for a customer:
 *   · a view, the moment a status is on screen (a member by account, a
 *     customer by a hash of their device key);
 *   · a tap, when someone opens the product a status is about.
 * A shop sees how many people it reached. It never sees who a customer was.
 */
export default function StatusViewer({ group, startIndex = 0, onClose, onSeen }) {
  const navigate = useNavigate();
  const vendor = useAuthStore((s) => s.vendor);
  const statuses = group?.statuses || [];
  const [index, setIndex] = useState(startIndex);
  const [paused, setPaused] = useState(false);
  const counted = useRef(new Set());
  const status = statuses[index] || null;

  const advance = useCallback((step) => {
    setIndex((current) => {
      const next = current + step;
      if (next < 0) return 0;
      if (next >= statuses.length) {
        onClose?.();
        return current;
      }
      return next;
    });
  }, [statuses.length, onClose]);

  // A view is counted once per status, the moment it is on screen.
  useEffect(() => {
    if (!status?.id || counted.current.has(status.id)) return;
    counted.current.add(status.id);
    const call = vendor?.id ? statusesAPI.view(status.id) : statusesAPI.seen(status.id);
    Promise.resolve(call)
      .then(() => onSeen?.(status.id))
      .catch(() => { /* A count that could not be kept must never stop the status. */ });
  }, [status?.id, vendor?.id, onSeen]);

  useEffect(() => {
    if (paused || statuses.length < 2) return undefined;
    const timer = setTimeout(() => advance(1), STATUS_DWELL_MS);
    return () => clearTimeout(timer);
  }, [index, paused, statuses.length, advance]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.();
      else if (event.key === "ArrowRight") advance(1);
      else if (event.key === "ArrowLeft") advance(-1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [advance, onClose]);

  if (!status) return null;

  const openProduct = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const call = vendor?.id ? statusesAPI.tap(status.id) : statusesAPI.tapped(status.id);
    Promise.resolve(call).catch(() => { /* The tap is a count, not a gate. */ });
    onClose?.();
    if (status.product?.to) navigate(status.product.to);
  };

  const saving = statusSaving(status);
  const price = statusPrice(status);
  const shop = group.vendor || {};

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${shop.business_name || "Shop"} updates`}
      data-testid="status-viewer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="relative flex h-full w-full max-w-md flex-col overflow-hidden bg-neutral-950 text-white sm:h-[90vh] sm:rounded-2xl">
        {/* One segment per status; the one on screen fills. */}
        <div className="flex gap-1 px-3 pt-3" aria-hidden="true">
          {statuses.map((item, position) => (
            <span key={item.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
              <span
                className={cn(
                  "block h-full rounded-full bg-white transition-[width] duration-200",
                  position < index ? "w-full" : position === index ? "w-full" : "w-0",
                )}
              />
            </span>
          ))}
        </div>

        <header className="flex items-center gap-2 px-3 py-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold">
            {initials(shop.business_name || shop.handle || "?")}
          </span>
          <div className="min-w-0 flex-1">
            <Link
              to={`/page/${shop.handle}`}
              onClick={() => onClose?.()}
              className="block truncate text-sm font-bold hover:underline"
            >
              {shop.business_name || shop.handle}
            </Link>
            <p className="flex items-center gap-1 truncate text-2xs text-white/70">
              {postedAt(status.created_at)}
              {shop.place && <><span aria-hidden="true">·</span><MapPin size={10} aria-hidden="true" />{shop.place}</>}
              {group.distance_km != null && <><span aria-hidden="true">·</span>{group.distance_km} km</>}
            </p>
          </div>
          {shop.rating_count > 0 && (
            <span className="inline-flex items-center gap-0.5 text-2xs font-bold text-amber-300">
              <Star size={12} aria-hidden="true" className="fill-current" />
              {Number(shop.rating_avg).toFixed(1)}
            </span>
          )}
          {vendor?.id && vendor.id !== shop.id && (
            <FollowButton operatorId={shop.id} className="min-h-9 border-white/30 bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-white/20" />
          )}
          <button
            type="button"
            onClick={() => onClose?.()}
            aria-label="Close updates"
            data-testid="status-viewer-close"
            className="rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {/* Tap left for the one before, right for the next. */}
        <div className="relative flex-1 overflow-y-auto">
          <button
            type="button"
            aria-label="Previous update"
            onClick={() => advance(-1)}
            className="absolute inset-y-0 left-0 z-10 w-1/3 focus:outline-none"
          />
          <button
            type="button"
            aria-label="Next update"
            onClick={() => advance(1)}
            className="absolute inset-y-0 right-0 z-10 w-2/3 focus:outline-none"
          />

          <div className="relative z-0 flex min-h-full flex-col justify-center gap-3 px-5 py-6">
            {status.media_url && (
              <img
                src={status.media_url}
                alt=""
                className="max-h-[45vh] w-full rounded-xl object-cover"
              />
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-white/15 px-2 py-0.5 text-micro font-bold uppercase tracking-wide">
                {purposeLabel(status.purpose)}
              </span>
              {status.pinned && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-micro font-bold">
                  <Pin size={10} aria-hidden="true" /> Pinned
                </span>
              )}
              {status.out_of_stock && (
                <span
                  data-testid="status-out-of-stock"
                  className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-micro font-bold"
                >
                  <PackageX size={10} aria-hidden="true" /> Out of stock
                </span>
              )}
            </div>

            {status.body && (
              <p className="whitespace-pre-line text-lg font-semibold leading-snug">{status.body}</p>
            )}

            {price && (
              <p className="flex flex-wrap items-baseline gap-2">
                <span className="text-2xl font-black">{price}</span>
                {status.was_amount != null && (
                  <span className="text-sm text-white/60 line-through">
                    {statusPrice({ price_amount: status.was_amount, price_currency: status.price_currency })}
                  </span>
                )}
                {saving != null && (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-micro font-bold">
                    {saving}% off
                  </span>
                )}
              </p>
            )}

            {status.product && (
              <a
                href={status.product.to}
                onClick={openProduct}
                data-testid="status-product"
                className="relative z-20 flex items-center gap-3 rounded-xl bg-white/10 p-3 hover:bg-white/15"
              >
                {status.product.image && (
                  <img src={status.product.image} alt="" className="h-12 w-12 rounded-lg object-cover" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">{status.product.name}</span>
                  <span className="block text-2xs text-white/70">
                    {status.out_of_stock
                      ? "Out of stock"
                      : status.product.available != null
                        ? `${status.product.available} available`
                        : "Open the listing"}
                  </span>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>

        <footer className="flex items-center justify-between gap-2 px-4 py-3 text-2xs text-white/70">
          <span className="inline-flex items-center gap-1">
            <ChevronLeft size={12} aria-hidden="true" />
            {index + 1} of {statuses.length}
          </span>
          <span>{timeLeft(status.expires_at)}</span>
        </footer>
      </div>
    </div>
  );
}
