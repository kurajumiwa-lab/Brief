import { Link } from "react-router-dom";

/**
 * THE WORKSPACE TILE — the unified home's compact application door
 * (2026-12-24, the redesign specification).
 *
 * The desktop icon squircle (AppWindowTile) made eight big tiles read like
 * eight separate applications stacked on one page. The spec's answer: a
 * compact horizontal card — the window's own colour on a small badge, the
 * name beside it, the badge when something real waits inside. Two columns,
 * twelve to sixteen pixels of padding, no caption repeating what the folder
 * says inside.
 *
 * What it deliberately keeps: the same `window-<slug>` test id, the same
 * /apps/<slug> destination, the same registry — every folder inside still
 * works, and the window still opens like an application. Only the tile's
 * shape changed.
 */
export default function WorkspaceTile({ window: win, badge = null }) {
  const Icon = win.icon;
  return (
    <Link
      to={`/apps/${win.slug}`}
      className="flex items-center gap-2.5 rounded-xl bg-surface-1 p-3 shadow-sm transition-colors hover:bg-surface-2"
      data-testid={`window-${win.slug}`}
      aria-label={`Open ${win.title} — ${win.tagline}`}
    >
      <span className="relative shrink-0">
        <span className={`grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br ${win.tint} text-white`}>
          <Icon size={17} strokeWidth={2} aria-hidden="true" />
        </span>
        {badge ? (
          <span
            className="absolute -right-1 -top-1 grid min-w-[1.2rem] place-items-center rounded-full border-2 border-surface-1 bg-accent-600 px-0.5 text-[0.58rem] font-bold leading-none text-white"
            aria-hidden="true"
          >
            {badge}
          </span>
        ) : null}
      </span>
      <span className="min-w-0 truncate text-[0.8rem] font-bold leading-tight text-ink-1">
        {win.title}
      </span>
    </Link>
  );
}
