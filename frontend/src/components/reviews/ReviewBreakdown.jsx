import { Link } from "react-router-dom";
import { BadgeCheck } from "lucide-react";
import { num } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { Stars } from "@/components/reviews/RatingBadge";

/**
 * THE SHOP'S REVIEWS, BROKEN DOWN — the honest star histogram a listing page
 * has room for (docs/market-read-sharkninja.md: their product-detail pages
 * carry rating tiles; ours carries the truth instead of the theatre).
 *
 * Purely presentational: the data comes from GET /shop-reviews/{id}, whose
 * `distribution` is computed from the same published rows the average is —
 * so the bars and the average can never disagree. Member reviews and
 * till-code customer reviews are counted together, exactly as the shop's
 * rating counts them.
 *
 * Silent when the shop has no published reviews: no empty counters, no
 * "0 stars", no invented enthusiasm. When till-code-verified customers are
 * among the returned reviews, that provenance is stated — and nothing more
 * is claimed than the returned set supports.
 */
export default function ReviewBreakdown({ data, handle, className = "" }) {
  const shop = data?.shop;
  const count = Number(shop?.rating_count || 0);
  const average = shop?.rating_avg;
  if (!shop || count <= 0 || average == null) return null;

  const distribution = data?.distribution || null;
  const verifiedAmongListed = (data?.reviews || []).some((review) => review.verified === true);

  return (
    <section
      data-testid="review-breakdown"
      aria-labelledby="review-breakdown-heading"
      className={cn("rounded-2xl border border-edge-1 bg-surface-1 p-5", className)}
    >
      <h3 id="review-breakdown-heading" className="text-sm font-bold text-ink-1">
        What buyers say about this shop
      </h3>

      <div className="mt-2 flex flex-wrap items-baseline gap-2">
        <span className="text-2xl font-extrabold tabular-nums text-ink-1">
          {Number(average).toFixed(1)}
        </span>
        <Stars value={Number(average)} size={15} />
        <span className="text-2xs font-semibold text-ink-3">
          {num(count)} review{count === 1 ? "" : "s"}
        </span>
      </div>

      {distribution ? (
        <ul className="mt-3 space-y-1.5" data-testid="review-histogram">
          {[5, 4, 3, 2, 1].map((stars) => {
            const rowCount = Number(distribution[String(stars)] || 0);
            const share = count > 0 ? Math.round((rowCount / count) * 100) : 0;
            return (
              <li key={stars} className="flex items-center gap-2">
                <span className="w-6 shrink-0 text-2xs font-bold tabular-nums text-ink-3">
                  {stars}★
                </span>
                <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-2">
                  <span
                    className="block h-full rounded-full bg-brand-600"
                    style={{ width: `${share}%` }}
                    aria-hidden="true"
                  />
                </span>
                <span className="w-8 shrink-0 text-right text-2xs font-semibold tabular-nums text-ink-3">
                  {num(rowCount)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {verifiedAmongListed && (
        <p className="mt-3 inline-flex items-center gap-1.5 text-2xs text-ink-3">
          <BadgeCheck size={13} aria-hidden="true" className="text-brand-700 dark:text-brand-300" />
          Includes reviews from till-code-verified customers.
        </p>
      )}

      {handle && (
        <p className="mt-3">
          <Link
            to={`/@${handle}`}
            className="text-2xs font-bold text-brand-700 underline underline-offset-2 dark:text-brand-300"
          >
            Read the reviews on the shop front
          </Link>
        </p>
      )}
    </section>
  );
}
