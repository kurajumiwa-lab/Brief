import { Link } from "react-router-dom";
import { QUICK_ACTIONS } from "@/config/windows";

/**
 * QUICK ACCESS — the fast lane under the greeting (unified home, 2026-12-24).
 *
 * Three actions a person reaches for without browsing: create, post an offer,
 * find work — exactly the three the redesign names. Each one is a plain link
 * to a real screen. What left kept its real door: search lives once, on
 * Explore; the receipt scanner lives in the Rewards & Wallet window; Inbox
 * lives in the fixed bottom navigation. One destination, one door.
 */
export default function QuickLaunch() {
  return (
    <section aria-labelledby="quick-access-heading" data-testid="quick-access">
      <h2
        id="quick-access-heading"
        className="text-micro font-bold uppercase tracking-[0.14em] text-ink-4"
      >
        Quick access
      </h2>
      <ul className="mt-2 grid grid-cols-3 gap-2">
        {QUICK_ACTIONS.map(({ key, label, icon: Icon, to, hint }) => (
          <li key={key}>
            <Link to={to} className="quick-chip h-full w-full" title={hint} data-testid={`quick-${key}`}>
              <Icon size={18} strokeWidth={2} className="text-brand-700" aria-hidden="true" />
              <span className="text-[0.68rem] font-bold leading-tight text-ink-2">{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
