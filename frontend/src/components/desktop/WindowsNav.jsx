import { Link, useLocation } from "react-router-dom";
import { Home, Plus } from "lucide-react";
import AppIcon from "./AppIcon";
import { WINDOWS } from "@/config/windows";
import { LogoMark } from "@/components/layout/Logo";
import { cn } from "@/lib/utils";

/**
 * THE WINDOWS, IN THE CHROME — two presentations of one registry.
 *
 *   WindowsGrid  the drawer's icon grid: the desktop, one tap from anywhere
 *   DesktopRail  the standing rail beside the app on wide screens
 *
 * Both read config/windows.js, so the map a person learns on Home is the map
 * they meet in the navigation. Neither invents a destination.
 */

/** The drawer's 2×4 icon grid of the eight windows. */
export function WindowsGrid({ onNavigate }) {
  const { pathname } = useLocation();
  return (
    <section aria-labelledby="windows-grid-heading" className="px-1 pt-4">
      <h2
        id="windows-grid-heading"
        className="px-2 pb-1.5 text-micro font-bold uppercase tracking-[0.12em] text-ink-4"
      >
        Wasta desktop
      </h2>
      <ul className="grid grid-cols-4 gap-1">
        {WINDOWS.map((win) => {
          const active = pathname === `/apps/${win.slug}`;
          return (
            <li key={win.slug}>
              <Link
                to={`/apps/${win.slug}`}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-1.5 rounded-xl px-1 py-2.5 text-center transition-colors hover:bg-surface-2",
                  active && "bg-brand-50 dark:bg-brand-500/15",
                )}
              >
                <AppIcon icon={win.icon} tint={win.tint} size="sm" />
                <span className="text-[0.62rem] font-bold leading-tight text-ink-2">
                  {win.title}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The standing rail for wide screens: Home, the eight windows and Create —
 * the desktop's taskbar, kept deliberately short so the drawer stays the home
 * of the long tail.
 */
export function DesktopRail() {
  const { pathname } = useLocation();
  return (
    <aside
      data-testid="desktop-rail"
      className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-edge-1 bg-surface-0 xl:flex"
      aria-label="Wasta windows"
    >
      <div className="flex items-center gap-2.5 px-4 pb-3 pt-5">
        <LogoMark size={30} />
        <div className="min-w-0">
          <p className="truncate text-sm font-extrabold tracking-tight text-ink-1">Wasta</p>
          <p className="text-micro font-semibold text-ink-4">Your digital desktop</p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 pb-4" aria-label="Windows">
        <Link
          to="/"
          className={cn("desk-rail-link", pathname === "/" && "bg-brand-50 text-brand-800")}
          aria-current={pathname === "/" ? "page" : undefined}
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-ink-2">
            <Home size={16} aria-hidden="true" />
          </span>
          Home
        </Link>

        <p className="px-3 pb-1 pt-4 text-micro font-bold uppercase tracking-[0.12em] text-ink-4">
          Windows
        </p>
        <ul className="space-y-0.5">
          {WINDOWS.map((win) => {
            const to = `/apps/${win.slug}`;
            const active = pathname === to;
            return (
              <li key={win.slug}>
                <Link
                  to={to}
                  aria-current={active ? "page" : undefined}
                  className={cn("desk-rail-link", active && "bg-brand-50 text-brand-800")}
                >
                  <AppIcon icon={win.icon} tint={win.tint} size="sm" className="h-8 w-8 rounded-lg" />
                  <span className="min-w-0">
                    <span className="block truncate">{win.title}</span>
                    <span className="block truncate text-[0.62rem] font-medium text-ink-4">
                      {win.shelves.length} places
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-edge-1 p-3">
        <Link
          to="/create"
          className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 text-xs font-bold text-white transition-colors hover:bg-brand-700"
        >
          <Plus size={16} aria-hidden="true" />
          Create
        </Link>
      </div>
    </aside>
  );
}
