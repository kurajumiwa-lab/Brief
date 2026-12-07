import { ArrowRight, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { SALES_TOOLS } from "@/config/navigation";

function ToolIcon({ icon: Icon }) {
  return (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
      <Icon size={18} aria-hidden="true" />
    </span>
  );
}

/**
 * BUSINESS TOOLS — what used to be Home's "Quick actions" block.
 *
 * The third design review separated managing from discovering: selling tools
 * are not marketplace discovery, and a shopper should not have to walk past the
 * stockroom to look at the stock. These three doors now sit in the Business
 * workspace, reached from Profile, where every other management door already
 * is — and they keep the same links, so nothing became unreachable.
 */
export function BusinessTools() {
  return (
    <nav aria-labelledby="business-tools" className="ds-shelf">
      <div>
        <p className="ds-eyebrow">Creators &amp; sales</p>
        <h2 id="business-tools" className="ds-title mt-0.5">Business tools</h2>
      </div>
      {/* Two by two on a phone, one row of four from `sm` up. A fourth tool
          in a three-column grid would leave one tile alone on its own row. */}
      <ul className="grid gap-2 min-[360px]:grid-cols-2 sm:grid-cols-4">
        {SALES_TOOLS.map(({ to, label, action, icon }) => (
          <li key={to} className="min-w-0">
            <Link to={to} className="ds-card ds-card-interactive ds-focus group flex h-full min-h-11 items-center gap-3 p-3 min-[360px]:flex-col min-[360px]:items-stretch min-[360px]:gap-2 sm:p-4">
              <span className="flex items-center justify-between gap-1">
                <ToolIcon icon={icon} />
                <ArrowRight size={15} aria-hidden="true" className="hidden text-ink-4 group-hover:text-ink-1 min-[360px]:block" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-2xs font-medium text-ink-3">{label}</span>
                <span className="text-sm font-bold leading-snug text-ink-1">{action}</span>
              </span>
              <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-4 min-[360px]:hidden" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Kept as an alias so older imports keep resolving to the same block. */
export const HomeSalesShortcuts = BusinessTools;

/** Profile explains the whole workflow, including both sides of a referral. */
export default function SalesTools() {
  return (
    <nav aria-labelledby="profile-sales-tools" className="ds-shelf">
      <h2 id="profile-sales-tools" className="ds-title">Sales and creator tools</h2>
      <ul className="ds-card divide-y divide-edge-1 p-1">
        {SALES_TOOLS.map(({ to, label, description, icon }) => (
          <li key={to}>
            <Link to={to} className="ds-tap-row ds-focus py-3">
              <ToolIcon icon={icon} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-ink-1">{label}</span>
                <span className="block text-xs leading-snug text-ink-3">{description}</span>
              </span>
              <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-4" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Separate destinations, not more post types: leave the local feed draft alone. */
export function BusinessPublishingLinks() {
  return (
    <nav aria-labelledby="business-publishing" className="ds-panel p-4">
      <h2 id="business-publishing" className="text-sm font-bold text-ink-1">Business publishing</h2>
      <p className="mt-0.5 text-xs text-ink-3">Use a dedicated editor instead of a feed post.</p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {SALES_TOOLS.map((tool) => {
          const { to, action } = tool.editor ?? tool;
          const Icon = tool.icon;
          return (
            <li key={to}>
              <Link to={to} className="ds-focus inline-flex min-h-11 items-center gap-2 rounded-xl border border-edge-2 bg-surface-1 px-3 py-1.5 text-xs font-bold text-ink-1 hover:border-edge-3">
                <Icon size={16} aria-hidden="true" className="shrink-0 text-brand-700 dark:text-brand-300" />
                {action}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
