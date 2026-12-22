import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import AppIcon from "./AppIcon";

/**
 * THE DESKTOP ICON — what a Wasta window looks like before it is opened.
 *
 * This is the transformation's defining element: not a website card, an
 * application icon. A gradient squircle badge, the name under it, one quiet
 * line of caption — and a tap that OPENS the window at /apps/:slug, where the
 * folder workspace appears inside an application frame.
 *
 * Everything here is a real link (one anchor — no nested click handlers),
 * keyboard-reachable, and it says what it opens.
 */
export default function AppWindowTile({ window: win, badge = null, index = 0 }) {
  const Icon = win.icon;
  // The tile's wash and lift take the window's own hue (docs/frameless-home.md):
  // "from-accent-600 …" names the CSS triplet the theme already owns.
  const tintName = String(win.tint || "").split(" ").find((c) => c.startsWith("from-"))?.slice(5) || "";
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.035, 0.35), duration: 0.28, ease: "easeOut" }}
    >
      <Link
        to={`/apps/${win.slug}`}
        className="desk-tile group"
        style={tintName ? { "--tint": `var(--${tintName})` } : undefined}
        data-testid={`window-${win.slug}`}
        aria-label={`Open ${win.title} — ${win.tagline}`}
      >
        <span className="relative">
          <AppIcon icon={Icon} tint={win.tint} size="lg" />
          {badge ? (
            <span
              className="absolute -right-1.5 -top-1.5 grid min-w-[1.35rem] place-items-center rounded-full border-2 border-surface-1 bg-accent-600 px-1 text-[0.62rem] font-bold leading-none text-white"
              aria-hidden="true"
            >
              {badge}
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 px-1">
          <span className="block text-[0.8rem] font-extrabold leading-tight text-ink-1">
            {win.title}
          </span>
          <span className="mt-0.5 block text-[0.66rem] leading-snug text-ink-4">
            {win.tagline}
          </span>
        </span>
      </Link>
    </motion.div>
  );
}
