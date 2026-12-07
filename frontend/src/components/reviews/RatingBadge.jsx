import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * WHAT CUSTOMERS SAID, IN ONE GLANCE.
 *
 * The same three facts everywhere a shop appears: the average, how many
 * reviews it is the average of, and whether that average is five stars — the
 * one thing that earns a shop the top of a list. No reviews is not a rating,
 * so the badge says nothing rather than showing a zero.
 */
export function Stars({ value = 0, size = 13, className = "" }) {
  const filled = Math.round(Number(value) || 0);
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} aria-hidden="true">
      {[1, 2, 3, 4, 5].map((step) => (
        <Star
          key={step}
          size={size}
          className={step <= filled ? "fill-amber-400 text-amber-500" : "text-edge-2"}
        />
      ))}
    </span>
  );
}

export default function RatingBadge({ avg, count, fiveStar = false, showEmpty = false, className = "" }) {
  const n = Number(count || 0);
  if (!n || avg === null || avg === undefined) {
    if (!showEmpty) return null;
    return <span className={cn("text-2xs text-ink-4", className)}>No reviews yet</span>;
  }
  const value = Number(avg);
  return (
    <span
      data-testid="rating-badge"
      className={cn("inline-flex items-center gap-1 text-2xs font-bold text-ink-2", className)}
      title={`${value.toFixed(1)} out of 5 from ${n} review${n === 1 ? "" : "s"}`}
    >
      <Star size={12} aria-hidden="true" className="fill-amber-400 text-amber-500" />
      <span>{value.toFixed(1)}</span>
      <span className="font-normal text-ink-4">({n})</span>
      {fiveStar && (
        <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-micro font-bold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
          Top rated
        </span>
      )}
    </span>
  );
}
