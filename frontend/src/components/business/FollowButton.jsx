import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { UserCheck, UserPlus } from "lucide-react";
import { toast } from "@/components/ui/Toast";
import { apiError, statusesAPI } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { cn } from "@/lib/utils";

/**
 * FOLLOW — the business, not the page.
 *
 * Following is a relationship between accounts, so this follows the operator
 * behind the page and reuses the one follow graph the product already has.
 * A signed-out visitor is sent to sign in and comes back to the same page;
 * an owner never sees the button on their own page.
 *
 * The count is shown because "Popular" on a badge is a claim, and the number
 * beside the button is the evidence for it.
 */
export default function FollowButton({ operatorId, followers = 0, className }) {
  const vendor = useAuthStore((s) => s.vendor);
  const location = useLocation();
  const [state, setState] = useState({ following: false, followers, busy: false });

  useEffect(() => {
    let live = true;
    if (!vendor?.id || !operatorId || vendor.id === operatorId) return undefined;
    statusesAPI
      .followState(operatorId)
      .then(({ data }) => {
        if (!live) return;
        setState({ following: !!data?.following, followers: Number(data?.followers) || 0, busy: false });
      })
      .catch(() => { /* The button still works; it simply starts from what the page said. */ });
    return () => { live = false; };
  }, [vendor?.id, operatorId]);

  if (!operatorId || vendor?.id === operatorId) return null;

  const base = cn(
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-bold transition-colors",
    className,
  );

  if (!vendor?.id) {
    return (
      <Link to="/auth" state={{ from: location.pathname + location.search }} className={cn(base, "border-edge-2 bg-surface-1 text-ink-1 hover:bg-surface-2")}>
        <UserPlus size={16} aria-hidden="true" />
        Follow
      </Link>
    );
  }

  const toggle = async () => {
    if (state.busy) return;
    const next = !state.following;
    setState((current) => ({
      ...current,
      following: next,
      followers: Math.max(0, current.followers + (next ? 1 : -1)),
      busy: true,
    }));
    try {
      if (next) await statusesAPI.follow(operatorId);
      else await statusesAPI.unfollow(operatorId);
    } catch (error) {
      setState((current) => ({
        ...current,
        following: !next,
        followers: Math.max(0, current.followers + (next ? -1 : 1)),
      }));
      toast.error(apiError(error, "Could not change that. Try again."));
    } finally {
      setState((current) => ({ ...current, busy: false }));
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={state.busy}
      aria-pressed={state.following}
      data-testid="follow-button"
      className={cn(
        base,
        state.following
          ? "border-brand-600 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
          : "border-edge-2 bg-surface-1 text-ink-1 hover:bg-surface-2",
      )}
    >
      {state.following ? <UserCheck size={16} aria-hidden="true" /> : <UserPlus size={16} aria-hidden="true" />}
      {state.following ? "Following" : "Follow"}
      {state.followers > 0 && <span className="text-2xs font-semibold opacity-75">· {state.followers}</span>}
    </button>
  );
}
