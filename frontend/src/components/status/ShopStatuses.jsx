import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PackageX, Pin } from "lucide-react";
import { statusesAPI } from "@/lib/api";
import { cn } from "@/lib/utils";
import { purposeLabel, statusPrice, statusSaving, timeLeft } from "@/config/statuses";

/**
 * WHAT A SHOP IS SAYING — on its own page.
 *
 * Two kinds of status appear here, and the difference is the whole point of a
 * pin: what is live today, and what the shop pinned because it is what it is
 * known for. A pinned status stays after its expiry, and the out-of-stock
 * stamp stays with it — a buyer who saw the offer last week learns why it is
 * gone, instead of finding an empty page.
 */
export default function ShopStatuses({ handle }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let live = true;
    setData(null);
    const request = statusesAPI?.shop?.(handle);
    if (!request?.then) return undefined;
    request
      .then((response) => { if (live) setData(response.data || null); })
      .catch(() => { if (live) setData(null); });
    return () => { live = false; };
  }, [handle]);

  const statuses = data?.statuses || [];
  if (!statuses.length) return null;

  return (
    <section
      aria-labelledby="shop-statuses-heading"
      data-testid="shop-statuses"
      className="space-y-2 border-t border-edge-1 pt-5"
    >
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-brand-700 dark:text-brand-300">Status</p>
          <h2 id="shop-statuses-heading" className="mt-1 text-lg font-bold text-ink-1">
            What this shop is saying
          </h2>
        </div>
        <span className="text-xs text-ink-3">{statuses.length} posted</span>
      </div>

      <ul className="space-y-2">
        {statuses.map((status) => {
          const saving = statusSaving(status);
          const ended = timeLeft(status.expires_at) === "Ended";
          return (
            <li
              key={status.id}
              data-testid="shop-status"
              className={cn(
                "rounded-2xl border p-3",
                status.out_of_stock
                  ? "border-edge-1 bg-surface-0 opacity-80"
                  : "border-edge-1 bg-surface-0",
              )}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-surface-2 px-2 py-0.5 text-micro font-bold uppercase tracking-wide text-ink-2">
                  {purposeLabel(status.purpose)}
                </span>
                {status.pinned && (
                  <span
                    data-testid="shop-status-pinned"
                    className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-micro font-bold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                  >
                    <Pin size={10} aria-hidden="true" /> Pinned
                  </span>
                )}
                {status.out_of_stock && (
                  <span
                    data-testid="shop-status-out-of-stock"
                    className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-micro font-bold text-white"
                  >
                    <PackageX size={10} aria-hidden="true" /> Out of stock
                  </span>
                )}
                <span className="ml-auto text-2xs text-ink-4">
                  {ended ? "Ended" : timeLeft(status.expires_at)}
                </span>
              </div>

              {status.body && (
                <p className={cn("mt-2 text-sm font-semibold text-ink-1", status.out_of_stock && "line-through")}>
                  {status.body}
                </p>
              )}

              {status.price_amount != null && (
                <p className="mt-1 flex flex-wrap items-baseline gap-2">
                  <span className="text-base font-black text-brand-700 dark:text-brand-300">
                    {statusPrice(status)}
                  </span>
                  {status.was_amount != null && (
                    <span className="text-xs text-ink-4 line-through">
                      {statusPrice({ price_amount: status.was_amount, price_currency: status.price_currency })}
                    </span>
                  )}
                  {saving != null && (
                    <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-micro font-bold text-white">
                      {saving}% off
                    </span>
                  )}
                </p>
              )}

              {status.product?.to && (
                <Link
                  to={status.product.to}
                  className="mt-2 inline-block text-2xs font-bold text-brand-700 underline underline-offset-2 dark:text-brand-300"
                >
                  {status.product.name}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
