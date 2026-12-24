/*
 * THE DECLUTTER (2026-12-24, the person's own markup of the live app): the
 * slogan kicker, the date line, the location pill with its info control and
 * the big search field are gone from the home header. Search lives once, on
 * Explore; location works in the background (see outsideStore) and is never
 * a pill the eye must step over. What stays is what a greeting is: a name,
 * an hour, and any trade actually waiting.
 */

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
  now = new Date(),
}) {
  const hour = now instanceof Date ? now.getHours() : new Date(now).getHours();
  const displayName = firstName || name;
  const counts = attention || { chats: 0, notifications: unread, waiting: 0 };

  return (
    <header className="home-hero" data-testid="home-hero">
      <h1 className="max-w-2xl font-display text-2xl font-semibold leading-tight tracking-tight text-ink-1 sm:text-3xl">
        {greetingFor(hour)}, {displayName}.
      </h1>
      {/* The unified home's welcome line (2026-12-24): one sentence that says
          what this place is — the network, the opportunities, the business. */}
      <p className="mt-1 text-xs font-medium text-ink-3" data-testid="home-welcome-line">
        Your network. Your opportunities. Your business.
      </p>

      {counts.waiting > 0 && (
        <p className="mt-2 text-2xs font-semibold text-ink-2">
          {counts.waiting} trade{counts.waiting === 1 ? "" : "s"} waiting on your confirmation
        </p>
      )}
    </header>
  );
}
