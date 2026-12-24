import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight, BadgeCheck, BookOpen, CalendarDays, Share2, Store, Truck, UserPlus, Wallet,
} from "lucide-react";
import Logo from "@/components/layout/Logo";
import Button from "@/components/ui/Button";
import { vendorAPI } from "@/lib/api";

/**
 * FOR YOUR BUSINESS — the onboarding edge (docs/onboarding-edge.md).
 *
 * Public and readable signed-out, because the businesses we are inviting have
 * no account yet and the link travels through WhatsApp. Where reach is bought
 * and connected-for, this page says the quiet part aloud: here it is leveled.
 * Every free promise names a feature that already ships — this is
 * publication, not promotion. The live counts are real and silent at zero;
 * no empty counter ever renders.
 */

const PROMISES = [
  {
    icon: BadgeCheck,
    title: "Your business page, free",
    line: "A public page on your own handle — shareable anywhere, card and all. Others sell you a website; here it is your name.",
  },
  {
    icon: Store,
    title: "Your shelf, free",
    line: "List what you actually have. No listing fee, no commission — your buyer pays you directly, and the platform holds no money.",
  },
  {
    icon: CalendarDays,
    title: "A stand at the expo, free",
    line: "A physical fair costs travel, a stand fee and a committee. Here a stand is free — and the fair never closes.",
  },
  {
    icon: BookOpen,
    title: "Reach that is leveled, not sold",
    line: "Nothing here is paid placement. What you publish travels nearest-first, on proof and proximity — never on who you know.",
  },
  {
    icon: Wallet,
    title: "Your records, free",
    line: "Receipts, invoices and your trade ledger — proof you keep, not a subscription. It stays yours.",
  },
];

export default function ForBusinessPage() {
  const [pulse, setPulse] = useState(null);

  useEffect(() => {
    let live = true;
    vendorAPI?.networkPulse?.()
      ?.then((res) => { if (live) setPulse(res.data || null); })
      ?.catch(() => { if (live) setPulse(null); });
    return () => { live = false; };
  }, []);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const shareHref = `https://wa.me/?text=${encodeURIComponent(`Where business reach is bought, here it is leveled. A business page, a shelf, an expo stand, your records — free: ${origin}/for-business`)}`;

  // Real counts, silent at zero. A zero is never rendered.
  const counts = [
    pulse?.businesses_with_visible_shelf > 0 && `${pulse.businesses_with_visible_shelf} ${pulse.businesses_with_visible_shelf === 1 ? "business" : "businesses"} trading with a visible shelf`,
    pulse?.runs_taking_orders > 0 && `${pulse.runs_taking_orders} ${pulse.runs_taking_orders === 1 ? "run" : "runs"} taking orders right now`,
    pulse?.free_expos_ahead > 0 && `${pulse.free_expos_ahead} free expo ${pulse.free_expos_ahead === 1 ? "stand" : "stands"} ahead`,
    pulse?.stories_published > 0 && `${pulse.stories_published} ${pulse.stories_published === 1 ? "story" : "stories"} published by the network`,
    pulse?.presences_claimed > 0 && `${pulse.presences_claimed} ${pulse.presences_claimed === 1 ? "business has" : "businesses have"} claimed their page through the network's own people`,
  ].filter(Boolean);

  return (
    <div className="min-h-screen bg-surface-0">
      <div className="mx-auto max-w-2xl px-4 py-10 sm:py-14">
        <Logo />

        <h1 className="mt-8 text-2xl sm:text-3xl font-bold tracking-tight text-ink-1">
          Your business. Leveled.
        </h1>
        <p className="mt-3 text-sm leading-6 text-ink-2">
          For too long, access — to shelves, to stands, to reach — has flowed to the connected
          and the paying. This is the other thing: a floor where your work speaks, your
          neighbours find you first, and every trader meets the same mechanics.
        </p>
        <p className="mt-3 text-sm font-semibold text-ink-1" data-testid="for-business-surprise">
          Where you expected an invoice, there is none.
        </p>

        <ul className="mt-8 space-y-3">
          {PROMISES.map(({ icon: Icon, title, line }) => (
            <li key={title} className="rounded-2xl bg-surface-1 shadow-sm p-4 flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
                <Icon size={17} aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-ink-1">{title}</span>
                <span className="mt-0.5 block text-xs leading-5 text-ink-3">{line}</span>
              </span>
            </li>
          ))}
        </ul>

        {/* The sixth reason — the loop closes rather than ends. */}
        <div className="mt-6 rounded-2xl bg-brand-700 px-5 py-5 text-white" data-testid="for-business-loop">
          <p className="flex items-center gap-2 text-sm font-bold">
            <Truck size={16} aria-hidden="true" /> And you are not alone here
          </p>
          <p className="mt-2 text-xs leading-5 text-white/90">
            A business that joins does not just find customers — it finds other businesses to
            work with. Source from each other, buy together on a run, refer what you cannot
            serve. Clients who work together; the loop closes instead of ending.
          </p>
        </div>

        {counts.length > 0 && (
          <div className="mt-6 rounded-2xl border border-edge-1 bg-surface-1 p-4" data-testid="for-business-counts">
            <p className="text-2xs font-semibold uppercase tracking-wide text-ink-4">On the network right now</p>
            <ul className="mt-2 space-y-1">
              {counts.map((lineText) => (
                <li key={lineText} className="text-xs text-ink-2">{lineText}</li>
              ))}
            </ul>
          </div>
        )}

        {/* THE ASSISTED DOOR (2026-12-24, docs/assisted-onboarding.md): a trader
            should not need digital expertise to become digitally visible. Five
            facts — yours or a neighbour's — and the business has a page today. */}
        <div className="mt-6 rounded-2xl border border-brand-200 bg-surface-1 p-4 dark:border-brand-500/30" data-testid="for-business-assisted">
          <p className="text-sm font-bold text-ink-1">No smartphone habits? No time? Someone can start it for you.</p>
          <p className="mt-1 text-xs leading-5 text-ink-3">
            Any trader — or a patron, an organiser, a field representative helping them —
            can add a business with five plain facts. It gets a shareable page immediately,
            and the owner claims it when they are ready. Tomorrow's work is never required today.
          </p>
          <Link to="/add-business" className="mt-3 inline-flex">
            <Button icon={UserPlus}>Add or claim a business — free</Button>
          </Link>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link to="/auth?mode=register">
            <Button size="lg" iconRight={ArrowRight}>Create my free account</Button>
          </Link>
          <a href={shareHref} target="_blank" rel="noreferrer" className="inline-flex">
            <Button size="lg" variant="secondary" icon={Share2}>Share with a business owner</Button>
          </a>
        </div>

        <p className="mt-6 text-2xs leading-5 text-ink-4">
          No paywall hides behind this. The platform holds no money — your buyers pay you
          directly — and reach here has no price tag, today or later.
        </p>
      </div>
    </div>
  );
}
