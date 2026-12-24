import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, BadgeCheck, Check, Share2, Store, Users } from "lucide-react";
import Logo from "@/components/layout/Logo";
import Button from "@/components/ui/Button";
import { presenceAPI, apiError } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";

/**
 * CLAIM A BUSINESS — the moment a pending presence becomes the trader's own
 * (docs/assisted-onboarding.md). The link was handed to whoever runs the
 * shop; opening it and signing in IS the ownership check, and the record
 * says exactly that. On success the same URL becomes their real business
 * page — and three doors open that already exist: share it, stock it, and
 * meet the network. Presence → Participation → Relationships.
 */
export default function ClaimBusinessPage() {
  const { token = "" } = useParams();
  const vendor = useAuthStore((s) => s.vendor);
  const navigate = useNavigate();
  const location = useLocation();

  const [preview, setPreview] = useState(null);
  const [error, setError] = useState(null);
  const [claiming, setClaiming] = useState(false);
  const [claimed, setClaimed] = useState(null);

  useEffect(() => {
    let live = true;
    presenceAPI.previewClaim(token)
      .then((r) => { if (live) setPreview(r.data); })
      .catch((e) => { if (live) setError(apiError(e, "This claim link is not valid.")); });
    return () => { live = false; };
  }, [token]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const from = `/claim/${token}`;

  async function claimNow() {
    setClaiming(true);
    setError(null);
    try {
      const res = await presenceAPI.claim(token);
      setClaimed(res.data);
    } catch (e) {
      setError(apiError(e, "The claim could not be completed just now."));
    } finally {
      setClaiming(false);
    }
  }

  if (claimed) {
    const shareUrl = `${origin}${claimed.share_url}`;
    return (
      <div className="min-h-screen bg-surface-0" data-testid="claim-done">
        <div className="mx-auto max-w-2xl px-4 py-10">
          <Logo />
          <p className="mt-8 flex items-center gap-2 text-sm font-bold text-brand-700 dark:text-brand-300">
            <BadgeCheck size={17} aria-hidden="true" /> It is yours.
          </p>
          <h1 className="mt-2 text-2xl font-bold text-ink-1 sm:text-3xl">Your business page is live.</h1>
          <p className="mt-3 text-sm leading-6 text-ink-2">
            The same link people may have already seen now opens YOUR page. Nothing was
            reprinted, nothing was lost. {claimed.note}
          </p>
          <p className="mt-2 text-2xs text-ink-4" data-testid="claim-basis">
            Ownership verified by: the claim link you were handed.
          </p>

          {/* The three layers, as doors that already exist. */}
          <div className="mt-6 space-y-3" data-testid="claim-next-steps">
            {claimed.next_steps.map((step) => (
              <Link key={step.key} to={step.to} className="block rounded-2xl border border-edge-1 bg-surface-1 p-4">
                <p className="text-2xs font-bold uppercase tracking-wide text-ink-4">{step.layer}</p>
                <p className="mt-1 flex items-center justify-between text-sm font-bold text-ink-1">
                  {step.label} <ArrowRight size={15} aria-hidden="true" />
                </p>
              </Link>
            ))}
          </div>

          <a href={`https://wa.me/?text=${encodeURIComponent(`Our business page: ${shareUrl}`)}`}
             target="_blank" rel="noreferrer" className="mt-5 inline-flex">
            <Button icon={Share2}>Share your page on WhatsApp</Button>
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface-0">
      <div className="mx-auto max-w-2xl px-4 py-10">
        <Logo />
        <h1 className="mt-8 text-2xl font-bold tracking-tight text-ink-1 sm:text-3xl">Claim this business</h1>

        {error && !preview && (
          <p className="mt-4 text-sm font-semibold text-red-600" role="alert" data-testid="claim-error">{error}</p>
        )}

        {preview && (
          <div className="mt-5 rounded-2xl border border-edge-1 bg-surface-1 p-5" data-testid="claim-preview">
            <p className="flex items-center gap-2 text-lg font-bold text-ink-1">
              <Store size={18} aria-hidden="true" /> {preview.presence.name}
            </p>
            {preview.presence.area && <p className="mt-1 text-xs text-ink-3">{preview.presence.area}</p>}
            {preview.presence.description && <p className="mt-2 text-sm text-ink-2">{preview.presence.description}</p>}
            <p className="mt-3 text-xs leading-5 text-ink-3">
              This page was added by someone who knows this business. If it is yours, claiming
              it makes it yours — free, permanently, with the same link.
            </p>

            {!preview.claimable && (
              <p className="mt-3 rounded-xl bg-surface-2 px-3 py-2 text-xs font-semibold text-ink-2" data-testid="claim-unavailable">
                {preview.reason}
              </p>
            )}

            {preview.claimable && !vendor?.id && (
              <div className="mt-4 space-y-2" data-testid="claim-signin">
                <p className="text-xs text-ink-2">Claiming attaches the page to your account — sign in or create one, free, and you will come straight back here.</p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => navigate("/auth?mode=register", { state: { from } })} iconRight={ArrowRight}>
                    Create my free account
                  </Button>
                  <Button variant="secondary" onClick={() => navigate("/auth", { state: { from } })}>
                    I already have an account
                  </Button>
                </div>
              </div>
            )}

            {preview.claimable && vendor?.id && (
              <Button className="mt-4" size="lg" onClick={claimNow} disabled={claiming} data-testid="claim-now">
                {claiming ? "Claiming…" : "This is my business — claim it"}
              </Button>
            )}

            {error && preview && <p className="mt-3 text-xs font-semibold text-red-600" role="alert">{error}</p>}
          </div>
        )}

        <p className="mt-6 flex items-center gap-1.5 text-2xs text-ink-4">
          <Users size={12} aria-hidden="true" /> Not your business? Nothing is changed without the claim link, and every page carries a report door.
        </p>
      </div>
    </div>
  );
}
