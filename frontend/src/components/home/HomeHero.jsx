import { useNavigate } from "react-router-dom";
import MarketplaceSearch from "@/components/search/MarketplaceSearch";
import LocationIndicator from "@/components/location/LocationIndicator";
import GlossaryButton from "@/components/home/GlossaryButton";
import { resultsHref } from "@/config/searchCategories";
import { BRAND } from "@/config/brand";

/**
 * SHELF 01 — WELCOME AND SEARCH.
 *
 * The review's first shelf, and its whole point is: search is the entry point,
 * so make it the loudest thing on the screen and give it room.
 *
 * What changed, and why:
 *
 *   · THE FOUR CHIPS ARE GONE. Goods / Services / Rentals / Events appeared
 *     here and again as the category shelf directly below. The review's rule is
 *     ONE primary category navigation; it now lives in shelf 03, where the
 *     categories have photographs and descriptions and can be recognised
 *     rather than decoded from four identical pills.
 *
 *   · THE FOREST PLATE IS GONE. The review's colour split is 70% light neutral.
 *     A full-width green block above the fold spent most of the page's green on
 *     a greeting. The greeting now sits on the page ground, in charcoal, and
 *     the green appears where it means something: the search field's action and
 *     the Meet Nearby banner further down.
 *
 *   · THE GLOSSARY ARRIVED. "How Wasta works" is a small info control in the
 *     masthead — never a home section, never a card.
 *
 * Chats and notifications stay in the permanent AppHeader and are not repeated.
 */

function greetingFor(hour) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default function HomeHero({
  name = "there",
  firstName,
  attention,
  unread = 0,
  term = "",
  onTermChange,
  now = new Date(),
}) {
  const navigate = useNavigate();
  const hour = now instanceof Date ? now.getHours() : new Date(now).getHours();
  const dateLabel = now instanceof Date
    ? now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })
    : "";
  const displayName = firstName || name;
  const counts = attention || { chats: 0, notifications: unread, waiting: 0 };

  return (
    <header className="home-hero" data-testid="home-hero">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-micro font-bold uppercase tracking-[0.14em] text-ink-4">
            {BRAND.name}
            <span className="mx-1 text-ink-4/60" aria-hidden="true">·</span>
            {BRAND.tagline}
          </p>
          <p className="mt-1 text-2xs font-semibold text-ink-4">{dateLabel}</p>
          <h1 className="mt-1.5 max-w-2xl font-display text-2xl font-semibold leading-tight tracking-tight text-ink-1 sm:text-3xl">
            {greetingFor(hour)}, {displayName}.
          </h1>
        </div>

        {/* `min-w-0 max-w-full`, not `shrink-0`: with a long area name this row
            used to be wider than a phone, which made the whole page wider than
            the screen and pushed half of it out of view. The pill shortens its
            label instead. */}
        <div className="flex min-w-0 max-w-full items-center gap-1">
          {/* The location control stays honest: no area is named until the
              person chooses one or the device provides it. */}
          <LocationIndicator className="min-w-0" />
          <GlossaryButton />
        </div>
      </div>

      {counts.waiting > 0 && (
        <p className="mt-2 text-2xs font-semibold text-ink-2">
          {counts.waiting} trade{counts.waiting === 1 ? "" : "s"} waiting on your confirmation
        </p>
      )}

      {/* Search is the shortest path from a thought to something real, so it
          gets the width and the one filled surface in this shelf. */}
      <div className="mt-4">
        <MarketplaceSearch
          variant="hero"
          value={term}
          onChange={onTermChange}
          onSubmit={(text) => navigate(resultsHref({ q: text }))}
          showCategories={false}
          placeholder="Search goods, services, rentals and events"
          aria-label="Search everything"
        />
      </div>
    </header>
  );
}
