import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft, ArrowUpRight, ChevronRight, Grid2X2, Home, List, Search, X,
} from "lucide-react";
import Breadcrumbs from "@/components/ui/Breadcrumbs";
import SearchInput from "@/components/ui/SearchInput";
import EmptyState from "@/components/ui/EmptyState";
import { rememberVisit } from "@/lib/windowRecent";
import { cn } from "@/lib/utils";

/**
 * THE OPENED WINDOW — what tapping a desktop icon opens.
 * ============================================================================
 *
 * This is the experience Wasta owns: opening a window feels like opening an
 * application on a computer, not like browsing to another website card. The
 * frame has a real title bar (back, breadcrumb, home), a real toolbar (search
 * this window, sort, switch between grid and list) and a folder workspace
 * underneath — every folder a real destination, every control doing what it
 * says.
 *
 * WHAT IS DELIBERATELY NOT HERE:
 *
 *   · No fake traffic-light buttons. Every control on the chrome works: the
 *     arrow goes back, the breadcrumb goes home, the house goes home.
 *   · No dead folders. A tile without a real page behind it does not ship.
 *   · No deep nesting. A window opens its folders; the folders open existing
 *     pages. Two levels, and the breadcrumb says exactly that.
 *
 * The opening motion is one restrained scale-and-slide (transform/opacity
 * only), and `prefers-reduced-motion` skips it.
 */

const SORTS = [
  { value: "suggested", label: "Suggested" },
  { value: "az", label: "A – Z" },
];

export default function WindowWorkspace({ window: win, recent = [], notice = null }) {
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const [term, setTerm] = useState("");
  const [sort, setSort] = useState("suggested");
  const [view, setView] = useState("grid");

  const needle = term.trim().toLowerCase();
  const folders = useMemo(() => {
    let list = win.shelves.filter(
      (shelf) =>
        !needle ||
        `${shelf.title} ${shelf.blurb}`.toLowerCase().includes(needle),
    );
    if (sort === "az") {
      list = [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }, [win, needle, sort]);

  // Recent folders of THIS window only — a window remembers its own room.
  const recentFolders = useMemo(() => {
    const known = new Set(win.shelves.map((shelf) => shelf.to));
    return recent.filter((item) => known.has(item.to)).slice(0, 4);
  }, [win, recent]);

  const openFolder = (shelf) => {
    rememberVisit(win.slug, { title: shelf.title, to: shelf.to });
  };

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 16, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto w-full max-w-5xl"
    >
      <div className="win-frame" data-testid={`window-page-${win.slug}`}>
        {/* ── TITLE BAR ─────────────────────────────────────────────────── */}
        <div className={cn("win-titlebar bg-gradient-to-br", win.tint)}>
          <div className="relative z-10 px-4 pb-4 pt-3 sm:px-6 sm:pb-5 sm:pt-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => navigate(-1)}
                aria-label="Go back"
                className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-white/15 px-2.5 text-2xs font-bold text-white transition-colors hover:bg-white/25"
                title="Go back"
              >
                <ArrowLeft size={14} aria-hidden="true" />
                Back
              </button>
              <Link
                to="/"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-white/15 px-2.5 text-2xs font-bold text-white transition-colors hover:bg-white/25"
                title="Wasta Home"
              >
                <Home size={14} aria-hidden="true" />
                Home
              </Link>
            </div>

            <div className="mt-3 flex items-start gap-3.5">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/20 shadow-sm" aria-hidden="true">
                <win.icon size={22} strokeWidth={1.9} />
              </span>
              <div className="min-w-0">
                <Breadcrumbs
                  items={[{ label: "Wasta Home", to: "/" }, { label: win.title }]}
                  className="[&_nav]:text-white/70 [&_a]:text-white/80 [&_a:hover]:text-white [&_span]:text-white [&_svg]:text-white/60"
                />
                <h1 className="mt-0.5 font-display text-2xl font-semibold leading-tight tracking-tight text-white sm:text-3xl">
                  {win.title}
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-white/85">{win.tagline}</p>
              </div>
            </div>
          </div>
        </div>

        {/* ── TOOLBAR ───────────────────────────────────────────────────── */}
        <div className="flex flex-wrap items-center gap-2 border-b border-edge-1 bg-surface-2/60 px-3 py-2.5 sm:px-5">
          <SearchInput
            value={term}
            onChange={setTerm}
            placeholder={`Search in ${win.title.toLowerCase()}…`}
            aria-label={`Search in ${win.title}`}
            className="min-w-[12rem] flex-1"
            size="sm"
          />
          <label className="flex items-center gap-1.5 text-2xs font-semibold text-ink-3">
            Sort
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value)}
              className="h-9 cursor-pointer rounded-lg border border-edge-1 bg-surface-1 px-2 text-2xs font-semibold text-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              aria-label="Sort folders"
            >
              {SORTS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <div
            role="group"
            aria-label="Folder view"
            className="flex overflow-hidden rounded-lg border border-edge-1 bg-surface-1"
          >
            {[
              { value: "grid", icon: Grid2X2, label: "Grid view" },
              { value: "list", icon: List, label: "List view" },
            ].map(({ value, icon: Icon, label }) => (
              <button
                key={value}
                type="button"
                onClick={() => setView(value)}
                aria-pressed={view === value}
                title={label}
                className={cn(
                  "grid h-9 w-9 place-items-center transition-colors",
                  view === value
                    ? "bg-brand-600 text-white"
                    : "text-ink-3 hover:bg-surface-2 hover:text-ink-1",
                )}
              >
                <Icon size={15} aria-hidden="true" />
                <span className="sr-only">{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* ── NOTICE ───────────────────────────────────────────────────── */}
        {/* A window may surface what is actually waiting inside it — a setup
            step, trades to confirm — above its folders. It renders only when
            something real is there; never an empty slot. */}
        {notice ? (
          <div className="border-b border-edge-1 px-3 py-3 sm:px-5" data-testid="window-notice">
            {notice}
          </div>
        ) : null}

        {/* ── WORKSPACE ─────────────────────────────────────────────────── */}
        <div className="px-3 py-4 sm:px-5 sm:py-5">
          {recentFolders.length > 0 && !needle ? (
            <nav aria-label="Recently visited" className="mb-4">
              <p className="text-micro font-bold uppercase tracking-[0.14em] text-ink-4">
                Recently visited
              </p>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {recentFolders.map((item) => (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      className="inline-flex min-h-8 items-center gap-1 rounded-full border border-edge-1 bg-surface-2/70 px-3 text-2xs font-semibold text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink-1"
                    >
                      {item.title}
                      <ChevronRight size={11} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}

          {folders.length === 0 ? (
            <EmptyState
              icon={Search}
              title={`Nothing matches “${term.trim()}” in ${win.title.toLowerCase()}`}
              description="Try a shorter word — or clear the search to see every folder in this window."
              action={
                <button
                  type="button"
                  onClick={() => setTerm("")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-brand-700"
                >
                  <X size={14} aria-hidden="true" />
                  Show every folder
                </button>
              }
            />
          ) : view === "grid" ? (
            <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {folders.map((shelf, index) => (
                <motion.li
                  key={shelf.to}
                  initial={reduced ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(index * 0.03, 0.24), duration: 0.22 }}
                >
                  <FolderLink shelf={shelf} win={win} onOpen={openFolder} />
                </motion.li>
              ))}
            </ul>
          ) : (
            <ul className="flex flex-col gap-2">
              {folders.map((shelf) => (
                <li key={shelf.to}>
                  <FolderLink shelf={shelf} win={win} onOpen={openFolder} layout="row" />
                </li>
              ))}
            </ul>
          )}

          {win.note ? (
            <p className="mt-5 flex items-center justify-center gap-1.5 border-t border-edge-1 pt-4 text-center text-micro text-ink-4">
              {win.note}
            </p>
          ) : null}
        </div>
      </div>
    </motion.div>
  );
}

/**
 * ONE FOLDER — the same tile in grid (icon over words) and list (words in a
 * row). Both are one anchor to one real page, and both remember the visit so
 * the window can offer "recently visited" next time.
 */
function FolderLink({ shelf, win, onOpen, layout = "grid" }) {
  const Icon = shelf.icon;
  const row = layout === "row";
  return (
    <Link
      to={shelf.to}
      onClick={() => onOpen(shelf)}
      className={row ? "folder-row group" : "folder-tile group"}
      data-testid={`folder-${shelf.to}`}
    >
      <span
        className={cn(
          "grid shrink-0 place-items-center rounded-xl",
          row ? "h-9 w-9" : "h-11 w-11",
          win.chip,
        )}
        aria-hidden="true"
      >
        <Icon size={row ? 16 : 19} strokeWidth={1.9} />
      </span>
      <span className={row ? "min-w-0 flex-1" : "min-w-0"}>
        <span className="flex items-center gap-1.5">
          <span className="truncate text-xs font-extrabold text-ink-1">{shelf.title}</span>
          <ArrowUpRight
            size={12}
            className="shrink-0 text-ink-4 opacity-0 transition-opacity group-hover:opacity-100"
            aria-hidden="true"
          />
        </span>
        <span
          className={cn(
            "mt-0.5 block text-2xs leading-relaxed text-ink-3",
            row ? "truncate" : "line-clamp-2",
          )}
        >
          {shelf.blurb}
        </span>
      </span>
    </Link>
  );
}
