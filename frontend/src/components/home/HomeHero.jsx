import { useNavigate } from "react-router-dom";
import MarketplaceSearch from "@/components/search/MarketplaceSearch";
import LocationIndicator from "@/components/location/LocationIndicator";
import { resultsHref } from "@/config/searchCategories";
import { BRAND } from "@/config/brand";

/**
 * THE HOME HERO — where you are, what you want.
 *
 * Chats and Notifications live in the top AppHeader so they are never
 * duplicated on Home.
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
    <header
      className="home-hero relative isolate overflow-hidden rounded-[1.75rem] bg-brand-600 p-5 text-white shadow-sm sm:p-7"
      data-testid="home-hero"
    >
      <div className="relative z-10 space-y-4">
        <div className="min-w-0">
          <p className="text-micro font-bold uppercase tracking-[0.16em] text-brand-100">
            {BRAND.name}
            <span className="mx-1 text-white/45" aria-hidden="true">·</span>
            {BRAND.tagline}
          </p>
          <p className="mt-4 text-micro font-semibold text-white/75">{dateLabel}</p>
          <h1 className="mt-1 max-w-2xl text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
            {greetingFor(hour)}, {displayName}. What’s moving?
          </h1>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-white/80">
            Your world. Your people. Your opportunities.
          </p>
        </div>

        {counts.waiting > 0 && (
          <p className="text-2xs font-semibold text-white/85">
            {counts.waiting} trade{counts.waiting === 1 ? "" : "s"} waiting on your confirmation
          </p>
        )}

        {/* A location control that stays honest, never guessing the area. */}
        <LocationIndicator tone="inverse" />

        {/* Search is the shortest path from a thought to something real. */}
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
