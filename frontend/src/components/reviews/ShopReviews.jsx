import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { BadgeCheck, Star, Trash2 } from "lucide-react";
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";
import { toast } from "@/components/ui/Toast";
import RatingBadge, { Stars } from "@/components/reviews/RatingBadge";
import { apiError, shopReviewsAPI } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { relativeTime } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { STATUS_COMMENT_MAX } from "@/config/statuses";

/**
 * REVIEWS OF A SHOP — the cheap interaction that makes a listing believable.
 *
 * Any member may review any shop except their own, and anyone may read the
 * reviews without an account. A member writes one review per shop and can
 * edit or remove it. A customer who used a till code at a checked shop is
 * shown here too, marked as such; the till-code review itself stays on the
 * shop's trust page.
 *
 * A shop whose published reviews average five stars is listed first in
 * Explore and Soko. That is the whole reward: position, never a fee.
 */
export default function ShopReviews({ shopId = null, handle = null, className = "" }) {
  const vendor = useAuthStore((s) => s.vendor);
  const here = useLocation();
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    const read = shopId ? shopReviewsAPI?.read : shopReviewsAPI?.byHandle;
    if (typeof read !== "function") {
      setState("error");
      return;
    }
    const request = shopId ? read(shopId) : read(handle);
    setState("loading");
    Promise.resolve(request)
      .then((response) => {
        setData(response.data || null);
        setState("ready");
      })
      .catch(() => {
        setData(null);
        setState("error");
      });
  }, [shopId, handle]);

  useEffect(() => { load(); }, [load]);

  // An existing review is the form's starting point: editing is the same form.
  useEffect(() => {
    setRating(Number(data?.mine?.rating || 0));
    setComment(data?.mine?.comment || "");
  }, [data?.mine?.rating, data?.mine?.comment]);

  if (state === "loading") return null;
  if (state === "error" || !data) return null;

  const shop = data.shop || {};
  const reviews = data.reviews || [];
  const mine = data.mine || null;
  const signedIn = Boolean(vendor?.id);
  const isOwner = signedIn && vendor.id === shop.id;

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!rating) {
      setError("Choose a number of stars first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body = { rating, comment: comment.trim() || null };
      if (mine) await shopReviewsAPI.edit(shop.id, body);
      else await shopReviewsAPI.write(shop.id, body);
      toast.success(mine ? "Your review was updated." : "Thank you — your review is up.");
      load();
    } catch (submitError) {
      setError(apiError(submitError, "That review could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await shopReviewsAPI.remove(shop.id);
      toast.success("Your review was removed.");
      setRating(0);
      setComment("");
      load();
    } catch (removeError) {
      toast.error(apiError(removeError, "That review could not be removed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="shop-reviews-heading"
      data-testid="shop-reviews"
      className={cn("space-y-3 border-t border-edge-1 pt-5", className)}
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-brand-700 dark:text-brand-300">Reviews</p>
          <h2 id="shop-reviews-heading" className="mt-1 text-lg font-bold text-ink-1">
            What customers say
          </h2>
        </div>
        <RatingBadge avg={shop.rating_avg} count={shop.rating_count} fiveStar={shop.five_star} showEmpty />
      </div>

      {shop.five_star && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-2xs font-semibold text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">
          Five stars from its customers — this shop’s listings are shown first.
        </p>
      )}

      {/* ── write one ── */}
      {data.can_review ? (
        <form onSubmit={submit} className="space-y-2 rounded-2xl border border-edge-1 bg-surface-0 p-3" data-testid="review-form">
          <div className="flex items-center gap-2">
            <span className="text-2xs font-semibold text-ink-2">Your rating</span>
            <span role="group" aria-label="Your rating" className="flex">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-label={`${value} star${value === 1 ? "" : "s"}`}
                  aria-pressed={rating === value}
                  data-testid={`review-star-${value}`}
                  onClick={() => setRating(value)}
                  className="rounded p-1 hover:bg-surface-2"
                >
                  <Star
                    size={20}
                    className={value <= rating ? "fill-amber-400 text-amber-500" : "text-edge-2"}
                  />
                </button>
              ))}
            </span>
          </div>
          <Textarea
            label="A sentence, if you want"
            rows={2}
            maxLength={STATUS_COMMENT_MAX}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="What was good, what was not?"
            hint={`${comment.length}/${STATUS_COMMENT_MAX}`}
          />
          {error && <p role="alert" className="text-2xs font-medium text-red-600 dark:text-red-400">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" loading={busy} data-testid="review-submit">
              {mine ? "Update my review" : "Post review"}
            </Button>
            {mine && (
              <Button type="button" size="sm" variant="dangerGhost" icon={Trash2} onClick={remove} disabled={busy}>
                Remove
              </Button>
            )}
          </div>
        </form>
      ) : isOwner ? (
        <p className="text-2xs text-ink-3">This is your shop. Customers can review it here.</p>
      ) : (
        <p className="text-2xs text-ink-3">
          <Link to="/auth" state={{ from: here.pathname + here.search }} className="font-bold text-brand-700 underline dark:text-brand-300">
            Sign in
          </Link>{" "}
          to review this shop. Reading them needs no account.
        </p>
      )}

      {/* ── the list ── */}
      {reviews.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-edge-2 px-4 py-5 text-center text-xs text-ink-3">
          No reviews yet. The first one is the one that makes the next person trust the listing.
        </p>
      ) : (
        <ul className="space-y-2">
          {reviews.map((review) => (
            <li key={review.id} className="rounded-2xl border border-edge-1 bg-surface-0 p-3" data-testid="shop-review">
              <div className="flex flex-wrap items-center gap-2">
                <Stars value={review.rating} />
                <span className="text-2xs font-bold text-ink-2">
                  {review.reviewer?.handle ? (
                    <Link to={`/page/${review.reviewer.handle}`} className="hover:underline">
                      {review.reviewer.name || `@${review.reviewer.handle}`}
                    </Link>
                  ) : "A customer"}
                </span>
                {review.verified && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-micro font-bold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                    <BadgeCheck size={10} aria-hidden="true" /> Till code
                  </span>
                )}
                {review.branch && (
                  <span className="text-micro text-ink-4">{review.branch.name}</span>
                )}
                {review.mine && (
                  <span className="rounded-full bg-surface-2 px-2 py-0.5 text-micro font-bold text-ink-2">Your review</span>
                )}
                <span className="ml-auto text-micro text-ink-4">{relativeTime(review.created_at)}</span>
              </div>
              {review.comment && <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{review.comment}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
