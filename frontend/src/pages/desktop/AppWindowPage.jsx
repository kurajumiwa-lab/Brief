import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, FolderOpen, ShieldCheck, ShoppingBag } from "lucide-react";
import WindowWorkspace from "@/components/desktop/WindowWorkspace";
import IdentityStrip from "@/components/home/IdentityStrip";
import { useOffice } from "@/hooks/useOffice";
import AppIcon from "@/components/desktop/AppIcon";
import EmptyState from "@/components/ui/EmptyState";
import { WINDOWS, windowBySlug } from "@/config/windows";
import { recentFor } from "@/lib/windowRecent";
import { rankFor } from "@/config/identity";
import { useAuthStore } from "@/stores/authStore";
import { useIdentityStore } from "@/stores/identityStore";
import { useStockStore } from "@/stores/stockStore";

/**
 * /apps/:slug — a Wasta window, opened.
 *
 * The route is thin on purpose: it resolves the window from the one registry
 * (config/windows.js), reads this device's recently-visited list, and renders
 * the application workspace. An unknown slug gets a real recovery screen with
 * the eight windows on it — never a blank page and never a silent redirect.
 *
 * WHAT A WINDOW MAY SURFACE ABOVE ITS FOLDERS. The home screen keeps no
 * dashboards, so the two things that genuinely wait on a person live inside
 * the windows that own them — and only when something real is there:
 *
 *   · My Wasta     the identity strip — the page you hand out, the office
 *                  you belong to, the WhatsApp share — plus the next setup
 *                  step when one waits. (The strip lived in the home feed's
 *                  "You" movement until the 2026-12-24 declutter moved the
 *                  identity to where it belongs: its own window.)
 *   · My Business  trades waiting on confirmation
 *
 * Both are the same real records the old home cards showed; neither is a
 * counter invented for decoration.
 */
export default function AppWindowPage() {
  const { slug } = useParams();
  const win = windowBySlug(slug);
  const [recent, setRecent] = useState([]);

  useEffect(() => {
    setRecent(recentFor(slug));
  }, [slug]);

  const notice = useWindowNotice(slug);

  if (!win) {
    return (
      <div className="mx-auto w-full max-w-2xl">
        <EmptyState
          icon={FolderOpen}
          title="That window does not exist"
          description="It may have been renamed. Every window on the Wasta desktop is below — one of them is the place you are looking for."
        />
        <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {WINDOWS.map((item) => (
            <li key={item.slug}>
              <Link to={`/apps/${item.slug}`} className="desk-tile h-full">
                <AppIcon icon={item.icon} tint={item.tint} size="md" />
                <span className="text-[0.72rem] font-extrabold text-ink-1">{item.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return <WindowWorkspace key={win.slug} window={win} recent={recent} notice={notice} />;
}

/**
 * The two notices above. Each one reads the same stores the old home cards
 * read, and returns null when there is nothing to say.
 */
function useWindowNotice(slug) {
  const vendor = useAuthStore((s) => s.vendor);
  const identity = useIdentityStore();
  const loadIdentity = useIdentityStore((s) => s.load);
  const movements = useStockStore((s) => s.movements);
  const fetchMovements = useStockStore((s) => s.fetchMovements);
  const { office } = useOffice();

  useEffect(() => {
    if (slug === "my-wasta") loadIdentity();
    if (slug === "my-business") fetchMovements?.().catch?.(() => {});
    // One read per window opening; the stores de-duplicate internally.
  }, [slug, loadIdentity, fetchMovements]);

  if (slug === "my-wasta") {
    const rank = rankFor({ vendor, identity });
    const name = vendor?.business_name || vendor?.vendor_handle || "there";
    const institution = office
      ? {
          name: office.name,
          line: `${office.my_role || "Member"}${office.area ? ` · ${office.area}` : ""}`,
        }
      : null;
    const page = {
      published: Boolean(vendor?.vendor_handle) && identity?.intent !== "explore",
      url: vendor?.vendor_handle ? `/p/${vendor.vendor_handle}` : null,
      href: vendor?.vendor_handle ? `/p/${vendor.vendor_handle}` : null,
    };
    return (
      <div className="space-y-3">
        <IdentityStrip name={name} page={page} institution={institution} />
        {rank && rank.level < 5 && rank.nextAction ? <SetupPrompt rank={rank} /> : null}
      </div>
    );
  }

  if (slug === "my-business") {
    const waiting = (movements || []).filter((movement) =>
      ["pending", "requested", "confirmed"].includes(movement.status),
    ).length;
    if (waiting > 0) {
      return (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 px-3.5 py-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-600 text-white">
            <ShoppingBag size={16} aria-hidden="true" />
          </span>
          <p className="min-w-0 flex-1 text-xs font-semibold text-brand-900">
            {waiting} trade{waiting === 1 ? "" : "s"} waiting on your confirmation
          </p>
          <Link
            to="/orders"
            className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-white px-3 text-2xs font-bold text-brand-800 transition-colors hover:bg-brand-100"
          >
            Open orders
            <ArrowRight size={12} aria-hidden="true" />
          </Link>
        </div>
      );
    }
    return null;
  }

  return null;
}

/** The one next step, in the window that owns the person's setup. */
function SetupPrompt({ rank }) {
  return (
    <div
      className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-700 px-3.5 py-2.5 text-white"
      data-testid="setup-prompt"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/15">
        <ShieldCheck size={16} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-micro font-bold uppercase tracking-[0.12em] text-white/70">
          Next step · level {rank.level} of 5
        </p>
        <p className="mt-0.5 text-xs font-extrabold leading-snug">{rank.nextAction.label}</p>
        {rank.nextAction.detail ? (
          <p className="mt-0.5 text-2xs leading-relaxed text-white/80">{rank.nextAction.detail}</p>
        ) : null}
      </div>
      <Link
        to={rank.nextAction.to}
        className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-white px-3 text-2xs font-bold text-brand-800 transition-colors hover:bg-brand-50"
      >
        {rank.nextAction.label}
        <ArrowRight size={12} aria-hidden="true" />
      </Link>
    </div>
  );
}
