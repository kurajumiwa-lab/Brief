import { Link } from "react-router-dom";
import { ArrowRight, MapPin } from "lucide-react";
import BusinessBadges from "@/components/business/BusinessBadges";
import Media from "@/components/ui/Media";
import { categoryIcon } from "@/config/businessCategories";
import { cn } from "@/lib/utils";

/**
 * A BUSINESS, AS A CARD.
 *
 * A photograph first, then the name, then where it is and how far, then a line
 * about what it does. The old card led with a niche label and a paragraph; a
 * directory people are meant to browse has to be looked at before it is read.
 *
 * One link per card. The whole card is the target (the title's link stretches
 * over it), so a keyboard user, a screen reader and a thumb all get the same
 * answer: the business's name, going to its page.
 */

/** "350 m away", "1.2 km away", "14 km away". Never invented: no point, no line. */
export function distanceLabel(km) {
  if (km === null || km === undefined || Number.isNaN(Number(km))) return null;
  const value = Number(km);
  if (value < 1) return `${Math.max(50, Math.round((value * 1000) / 50) * 50)} m away`;
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} km away`;
}

const initialsOf = (name) =>
  String(name || "B")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() || "")
    .join("") || "B";

export default function BusinessCard({ page, className }) {
  const name = page.name || page.title || "Business page";
  const cover = page.cover_url || page.gallery_url || null;
  const Icon = categoryIcon(page.category || (page.categories || [])[0]);
  const categories = (page.categories?.length ? page.categories : [page.category]).filter(Boolean).slice(0, 2);
  const tags = (page.tags || []).slice(0, 3);
  const place = page.place || page.location || null;
  const distance = distanceLabel(page.distance_km);
  const summary = page.summary || page.description || page.tagline || "";

  return (
    <li className={cn("min-w-0", className)} data-testid="business-card">
      <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-edge-1 bg-surface-1 shadow-xs transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-brand-500">
        <div className="relative aspect-[16/9] w-full overflow-hidden bg-surface-2">
          <Media
            src={cover}
            alt=""
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            fallback={
              // No photograph to show is a designed state: the category's own
              // colour and icon, never a broken image and never a borrowed
              // picture that would pretend to be this business.
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand-700 via-brand-600 to-accent-700 text-white/90">
                <Icon size={44} aria-hidden="true" />
              </div>
            }
          />
          {page.logo_url && (
            <Media
              src={page.logo_url}
              alt=""
              className="absolute bottom-3 left-3 h-12 w-12 rounded-xl border-2 border-surface-1 bg-surface-1 object-cover shadow-sm"
              fallback={null}
            />
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
          <BusinessBadges badges={page.badges} followers={page.followers} />

          <h3 className="text-base font-extrabold leading-snug tracking-tight text-ink-1">
            {/* The one link. Its ::after covers the card, so the whole card is
                the click target while the accessible name stays the name. */}
            <Link
              to={page.to || `/page/${page.handle}`}
              className="after:absolute after:inset-0 after:content-[''] focus:outline-none"
            >
              {name}
            </Link>
          </h3>

          {(categories.length > 0 || tags.length > 0) && (
            <ul className="flex flex-wrap gap-1" aria-label="Categories and tags">
              {categories.map((category) => (
                <li
                  key={`c-${category}`}
                  className="rounded-full bg-brand-50 px-2 py-0.5 text-micro font-bold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                >
                  {category}
                </li>
              ))}
              {tags.map((tag) => (
                <li
                  key={`t-${tag}`}
                  className="rounded-full bg-surface-2 px-2 py-0.5 text-micro font-medium text-ink-3"
                >
                  {tag}
                </li>
              ))}
            </ul>
          )}

          {(place || distance) && (
            <p className="flex flex-wrap items-center gap-x-1.5 text-2xs text-ink-3">
              <MapPin size={12} aria-hidden="true" className="shrink-0" />
              {place && <span className="truncate">{place}</span>}
              {place && distance && <span aria-hidden="true">·</span>}
              {distance && <span className="font-semibold text-ink-2">{distance}</span>}
            </p>
          )}

          {summary && <p className="line-clamp-2 text-xs leading-relaxed text-ink-3">{summary}</p>}

          <span
            aria-hidden="true"
            className="mt-auto inline-flex w-fit items-center gap-1 pt-1 text-xs font-bold text-brand-700 dark:text-brand-300"
          >
            View page
            <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
          </span>
        </div>
      </article>
    </li>
  );
}

/** A card-shaped placeholder, so the grid does not jump when results arrive. */
export function BusinessCardSkeleton() {
  return (
    <li className="overflow-hidden rounded-2xl border border-edge-1 bg-surface-1" aria-hidden="true">
      <div className="aspect-[16/9] w-full animate-pulse bg-surface-2" />
      <div className="space-y-2 p-4">
        <div className="h-4 w-2/3 animate-pulse rounded bg-surface-2" />
        <div className="h-3 w-1/3 animate-pulse rounded bg-surface-2" />
        <div className="h-3 w-full animate-pulse rounded bg-surface-2" />
      </div>
    </li>
  );
}

export { initialsOf };
