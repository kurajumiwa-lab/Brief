import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Store } from "lucide-react";
import BusinessCard, { BusinessCardSkeleton } from "@/components/business/BusinessCard";
import { apiError, businessPagesAPI } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * THE BUSINESS DIRECTORY.
 *
 * Pictures first, then the doors: a category chip narrows to one trade, a tag
 * chip narrows to the owner's own words, and a search narrows to both. Every
 * choice is in the URL, so a link to "Furniture, Home delivery" is a link
 * somebody can send.
 *
 * What it will not do is list a half-built page. A page appears here only once
 * it names its category, says what it does and shows a photograph — the rule
 * the owner asked for, kept.
 */

const SORTS = [
  { value: "newest", label: "Newest" },
  { value: "nearest", label: "Nearest" },
  { value: "popular", label: "Most followed" },
];

const EMPTY = {
  status: "loading",
  pages: [],
  categories: [],
  tags: [],
  niches: [],
  total: 0,
  error: "",
};

export default function BusinessDirectory({ query = "", location = null, demoPages = null, className }) {
  const [params, setParams] = useSearchParams();
  const category = params.get("category") || "";
  const selectedTags = useMemo(
    () => (params.get("tag") || "").split(",").map((tag) => tag.trim()).filter(Boolean),
    [params],
  );
  const sort = SORTS.some((option) => option.value === params.get("sort")) ? params.get("sort") : "newest";
  const within = params.get("within") === "1";

  // The visitor's own search point, never the page's. It decides distance and
  // what "near you" means; it never decides what is listed unless they ask.
  const lat = location?.lat ?? null;
  const lng = location?.lng ?? null;
  const radius = location?.radius_km ?? null;
  const hasPoint = lat !== null && lng !== null;

  const [state, setState] = useState(EMPTY);
  const [reload, setReload] = useState(0);

  const setParam = (patch) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  };

  const toggleTag = (tag) => {
    const key = tag.toLowerCase();
    const kept = selectedTags.filter((chosen) => chosen.toLowerCase() !== key);
    const next = selectedTags.some((chosen) => chosen.toLowerCase() === key) ? kept : [...kept, tag];
    setParam({ tag: next.join(",") });
  };

  const tagParam = selectedTags.join(",");
  useEffect(() => {
    // The dev-only preview path: fixture pages, no network.
    if (demoPages) {
      setState({
        status: "ready", pages: demoPages, categories: [], tags: [], niches: [],
        total: demoPages.length, error: "",
      });
      return undefined;
    }
    let live = true;
    setState((current) => ({ ...current, status: "loading", error: "" }));
    businessPagesAPI
      .discover({
        q: query || undefined,
        category: category || undefined,
        tags: tagParam || undefined,
        lat: hasPoint ? lat : undefined,
        lng: hasPoint ? lng : undefined,
        radius_km: hasPoint && radius !== null ? radius : undefined,
        within_radius: within && hasPoint && radius !== null ? true : undefined,
        sort,
        limit: 60,
      })
      .then(({ data }) => {
        if (!live) return;
        const pages = Array.isArray(data?.pages) ? data.pages : [];
        setState({
          status: "ready",
          pages,
          categories: Array.isArray(data?.categories) ? data.categories : [],
          tags: Array.isArray(data?.tags) ? data.tags : [],
          niches: Array.isArray(data?.niches) ? data.niches : [],
          total: Number.isFinite(data?.total) ? data.total : pages.length,
          error: "",
        });
      })
      .catch((error) => {
        if (!live) return;
        setState((current) => ({
          ...current,
          status: "error",
          error: apiError(error, "Businesses could not be loaded."),
        }));
      });
    return () => { live = false; };
  }, [demoPages, query, category, tagParam, sort, within, hasPoint, lat, lng, radius, reload]);

  const categories = state.categories.length
    ? state.categories
    : state.niches.map((row) => ({ name: row.niche, pages: row.pages }));
  // A tag chosen from a link stays on screen even if the counts moved under it.
  const tagOptions = useMemo(() => {
    const known = new Map(state.tags.map((row) => [row.tag.toLowerCase(), row]));
    selectedTags.forEach((tag) => {
      if (!known.has(tag.toLowerCase())) known.set(tag.toLowerCase(), { tag, pages: 0 });
    });
    return [...known.values()].sort((a, b) => b.pages - a.pages || a.tag.localeCompare(b.tag));
  }, [state.tags, selectedTags]);

  const countText = state.status === "ready"
    ? `${state.total} ${state.total === 1 ? "business" : "businesses"}${category ? ` in ${category}` : ""}${selectedTags.length ? ` · ${selectedTags.join(", ")}` : ""}`
    : "";

  return (
    <section
      aria-labelledby="business-directory-heading"
      data-testid="business-directory"
      className={cn("space-y-4", className)}
    >
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="ds-eyebrow">Browse businesses</p>
          <h2 id="business-directory-heading" className="mt-1 text-lg font-bold text-ink-1">
            Businesses on Wasta
          </h2>
          <p className="text-xs text-ink-3">
            Only pages that say what they do and show a photograph are listed. You are never shown a
            directory of strangers.
          </p>
        </div>
        <Store size={20} aria-hidden="true" className="mb-1 shrink-0 text-brand-700 dark:text-brand-300" />
      </div>

      {/* The doors: one category, or all of them. */}
      <div className="flex flex-wrap gap-1.5" data-testid="page-niches" role="group" aria-label="Business categories">
        <button
          type="button"
          aria-pressed={!category}
          onClick={() => setParam({ category: "" })}
          className="rounded-full border border-edge-2 px-3 py-1.5 text-2xs font-bold text-ink-3 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white"
        >
          All categories
        </button>
        {categories.map((row) => (
          <button
            key={row.name}
            type="button"
            aria-pressed={category.toLowerCase() === row.name.toLowerCase()}
            onClick={() => setParam({ category: category.toLowerCase() === row.name.toLowerCase() ? "" : row.name })}
            className="rounded-full border border-edge-2 px-3 py-1.5 text-2xs font-bold text-ink-3 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white"
          >
            {row.name}
            <span className="ml-1 opacity-70">{row.pages}</span>
          </button>
        ))}
      </div>

      {/* The owner's words. A tag narrows; two tags narrow further. */}
      {tagOptions.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="page-tags" role="group" aria-label="Tags">
          {tagOptions.map((row) => {
            const pressed = selectedTags.some((tag) => tag.toLowerCase() === row.tag.toLowerCase());
            return (
              <button
                key={row.tag}
                type="button"
                aria-pressed={pressed}
                onClick={() => toggleTag(row.tag)}
                className="rounded-full bg-surface-2 px-2.5 py-1 text-micro font-semibold text-ink-3 aria-pressed:bg-brand-50 aria-pressed:text-brand-700 dark:aria-pressed:bg-brand-500/15 dark:aria-pressed:text-brand-300"
              >
                {row.tag}
                {row.pages > 0 && <span className="ml-1 opacity-70">{row.pages}</span>}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-2xs text-ink-3" aria-live="polite">{countText}</p>
        <div className="flex flex-wrap items-center gap-3">
          {hasPoint && radius !== null && (
            <label className="flex items-center gap-1.5 text-2xs font-semibold text-ink-3">
              <input
                type="checkbox"
                checked={within}
                onChange={(event) => setParam({ within: event.target.checked ? "1" : "" })}
              />
              Within {radius} km
            </label>
          )}
          <label className="flex items-center gap-1.5 text-2xs font-semibold text-ink-3">
            Sort
            <select
              aria-label="Sort businesses"
              value={sort}
              onChange={(event) => setParam({ sort: event.target.value === "newest" ? "" : event.target.value })}
              className="rounded-lg border border-edge-1 bg-surface-1 px-2 py-1 text-2xs font-semibold text-ink-1"
            >
              {SORTS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {state.status === "loading" ? (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => <BusinessCardSkeleton key={index} />)}
        </ul>
      ) : state.status === "error" ? (
        <div role="alert" className="rounded-xl border border-edge-1 p-4 text-sm text-ink-2">
          {state.error}
          <button type="button" onClick={() => setReload((value) => value + 1)} className="ml-2 font-bold text-brand-700">
            Try again
          </button>
        </div>
      ) : state.pages.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-edge-2 bg-surface-0 px-5 py-8 text-center text-sm text-ink-3" data-testid="page-directory-empty">
          {category
            ? `No businesses in ${category} yet.`
            : selectedTags.length
              ? "No business carries all of those tags."
              : query
                ? `No business matches “${query}”.`
                : within
                  ? `Nothing within ${radius} km yet.`
                  : "No businesses are listed yet. A page appears here once it names its category, describes what it does and shows a photograph."}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="public-pages-results">
          {state.pages.map((page) => <BusinessCard key={page.id} page={page} />)}
        </ul>
      )}
    </section>
  );
}
