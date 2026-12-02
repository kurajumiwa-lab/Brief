import { Link, useNavigate } from "react-router-dom";
import { CalendarDays, KeyRound, Package, Wrench } from "lucide-react";
import MarketplaceSearch from "@/components/search/MarketplaceSearch";
import LocationIndicator from "@/components/location/LocationIndicator";
import { resultsHref } from "@/config/searchCategories";
import { BRAND } from "@/config/brand";

/**
 * THE HOME HERO — where you are, what you want.
 *
 * The review's first screen is deliberately short: a greeting, one search and
 * the four category doors. Chats and Notifications live in the permanent
 * AppHeader, so they are never repeated here.
 *
 * The weave is the one decorative gesture: a kente-inspired band of forest,
 * gold and terracotta. It is aria-hidden and never sits behind copy.
 */
const CHIPS = [
  { key: "goods", label: "Goods", icon: Package },
  { key: "services", label: "Services", icon: Wrench },
  { key: "rentals", label: "Rentals", icon: KeyRound },
  { key: "events", label: "Events", icon: CalendarDays },
];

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
      className="home-hero relative isolate overflow-hidden rounded-[1.75rem] bg-brand-600 text-white shadow-sm"
      data-testid="home-hero"
    >
      <div className="wasta-kente relative z-10" aria-hidden="true" />
      <div className="relative z-10 space-y-4 p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-micro font-bold uppercase tracking-[0.16em] text-gold-300">
              {BRAND.name}
              <span className="mx-1 text-white/45" aria-hidden="true">·</span>
              {BRAND.tagline}
            </p>
            <p className="mt-3 text-micro font-semibold text-white/75">{dateLabel}</p>
            <h1 className="mt-1 max-w-2xl font-display text-2xl font-semibold leading-tight tracking-tight text-white sm:text-3xl">
              {greetingFor(hour)}, {displayName}.
            </h1>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-white/85">
              What are you looking for today?
            </p>
          </div>

          {/* The location control stays honest: no area is named until the
              person chooses one or the device provides it. */}
          <LocationIndicator tone="inverse" className="shrink-0" />
        </div>

        {counts.waiting > 0 && (
          <p className="text-2xs font-semibold text-white/90">
            {counts.waiting} trade{counts.waiting === 1 ? "" : "s"} waiting on your confirmation
          </p>
        )}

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

        <nav aria-label="Browse categories" className="flex flex-wrap gap-2">
          {CHIPS.map(({ key, label, icon: Icon }) => (
            <Link
              key={key}
              to={resultsHref({ category: key })}
              data-testid={`hero-chip-${key}`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3.5 text-2xs font-bold text-white backdrop-blur transition-colors hover:border-white/55 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <Icon size={13} aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
