import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, BadgeCheck, ShieldCheck, Store } from "lucide-react";
import Button from "@/components/ui/Button";
import Logo from "@/components/layout/Logo";
import { PageSpinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toast";
import { referralAPI, apiError } from "@/lib/api";
import { rememberAffiliateCode } from "@/lib/affiliateCode";
import { useAuthStore } from "@/stores/authStore";

/**
 * AN AFFILIATE LINK, OPENED BY A STRANGER.
 *
 * A shared link has to work before anyone has an account — that is the whole
 * point of a link. So this page says who invited them, what the programme
 * actually pays (a slice of Wasta's fee, never the seller's price), and then
 * gets out of the way.
 *
 * The code is remembered on the device. When the visitor signs up or shops,
 * the claim is attached then — this page never creates an attribution by
 * itself, because a page view is not a customer.
 */
export default function AffiliateLandingPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const [claiming, setClaiming] = useState(false);

  useEffect(() => {
    rememberAffiliateCode(code);
  }, [code]);

  const claim = async () => {
    setClaiming(true);
    try {
      await referralAPI.attributeAffiliate(code);
      toast.success("Saved. If you buy through Wasta, the introducer's share comes from Wasta's fee.");
      navigate("/", { replace: true });
    } catch (err) {
      toast.error(apiError(err, "That affiliate link could not be used."));
    } finally {
      setClaiming(false);
    }
  };

  if (!code) return <PageSpinner label="Opening the invitation…" />;

  return (
    <div className="min-h-dvh bg-surface-0">
      <div className="mx-auto w-full max-w-lg px-4 py-10 sm:px-6">
        <Logo />

        <div className="mt-8 rounded-2xl border border-edge-1 bg-surface-1 p-5 sm:p-6">
          <p className="flex items-center gap-1.5 text-micro font-bold uppercase tracking-[0.14em] text-ink-4">
            <BadgeCheck size={12} aria-hidden="true" />
            Affiliate invitation
          </p>
          <h1 className="mt-2 font-display text-2xl font-semibold leading-tight tracking-tight text-ink-1">
            You were invited to Wasta
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            Wasta is a marketplace for goods, services, rentals and events, with a Page for every
            business and a verified receipt behind every trade.
          </p>

          <dl className="mt-4 space-y-2 rounded-xl bg-surface-2 p-3 text-2xs leading-relaxed text-ink-3">
            <div>
              <dt className="font-bold text-ink-1">What your introducer earns</dt>
              <dd>A share of Wasta&rsquo;s own fee — never a cut of the seller&rsquo;s price, and always under 50%.</dd>
            </div>
            <div>
              <dt className="font-bold text-ink-1">What it changes for you</dt>
              <dd>Nothing. Prices, delivery and terms are the seller&rsquo;s, the same for everyone.</dd>
            </div>
            <div>
              <dt className="font-bold text-ink-1">Invite code</dt>
              <dd className="font-mono font-bold text-ink-1">{String(code).toUpperCase()}</dd>
            </div>
          </dl>

          <div className="mt-4 flex flex-wrap gap-2">
            {token ? (
              <Button onClick={claim} disabled={claiming}>
                {claiming ? "Saving…" : "Continue to Wasta"}
                <ArrowRight size={14} aria-hidden="true" />
              </Button>
            ) : (
              <Link
                to="/auth?mode=register"
                state={{ from: `/affiliate?code=${encodeURIComponent(code)}` }}
                className="ds-cta ds-focus inline-flex min-h-11 items-center gap-1.5 px-4 text-xs"
              >
                Create an account
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            )}
            <Link to="/" className="ds-cta-secondary ds-focus inline-flex min-h-11 items-center px-4 text-xs">
              Just look around
            </Link>
          </div>

          <p className="mt-3 flex items-start gap-1.5 text-2xs leading-relaxed text-ink-4">
            <ShieldCheck size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
            No money changes hands here. Wasta holds no funds and pays no one on your behalf.
          </p>
        </div>

        <p className="mt-4 flex items-center gap-1.5 text-2xs text-ink-4">
          <Store size={12} aria-hidden="true" />
          Own a business? A Page is free, and a page with a niche and a photo is listed in its niche.
        </p>
      </div>
    </div>
  );
}
