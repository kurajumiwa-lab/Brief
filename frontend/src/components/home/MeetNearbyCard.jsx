import { Link } from "react-router-dom";
import { ArrowRight, ShieldCheck, Users } from "lucide-react";

/**
 * SHELF 05 — MEET NEARBY.
 *
 * The review redraws this as a COMPACT BANNER with ONE action, and three chips
 * naming the three ways people actually meet here: co-buying, sharing a
 * delivery, and meeting up. Previously it was a large green plate with two
 * competing buttons and a paragraph about safety.
 *
 * The safety sentence is not deleted — the review asks that privacy be
 * explained — it moves to one line under the action, because "your exact
 * location stays private until you both agree" is the fact that makes the
 * meeting acceptable, not decoration.
 *
 * This is one of the two places on Home allowed to be a strong forest surface
 * (the other is the search door in the hero): the review's 20% green, spent
 * where it means something.
 */
const WAYS = [
  { label: "Co-buy", title: "Split a bulk order with people nearby" },
  { label: "Delivery", title: "Share one delivery run" },
  { label: "Meetups", title: "Meet face to face, in public" },
];

export default function MeetNearbyCard({ activityCount = 0 }) {
  return (
    <section
      aria-labelledby="meet-nearby-heading"
      data-testid="meet-nearby"
      className="relative isolate overflow-hidden rounded-2xl bg-brand-700 text-white"
    >
      <div className="wasta-weave pointer-events-none absolute inset-0 -z-10 opacity-50" aria-hidden="true" />
      <div className="relative px-4 py-4 sm:px-5">
        <p className="flex items-center gap-1.5 text-micro font-bold uppercase tracking-[0.16em] text-gold-300">
          <Users size={12} aria-hidden="true" />
          Shelf 05 · Connect
        </p>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-3">
          <h2 id="meet-nearby-heading" className="text-lg font-extrabold leading-snug tracking-tight text-white">
            Meet nearby
          </h2>
          <Link
            to="/network?tab=suggested"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-bold text-brand-800 transition-colors hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            Explore connections
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>

        <ul className="mt-3 flex flex-wrap gap-1.5">
          {WAYS.map(({ label, title }) => (
            <li key={label}>
              <span
                title={title}
                className="inline-flex min-h-8 items-center rounded-full border border-white/25 bg-white/10 px-3 text-2xs font-bold text-white"
              >
                {label}
              </span>
            </li>
          ))}
        </ul>

        <p className="mt-2.5 flex items-start gap-1.5 text-micro leading-relaxed text-white/80">
          <ShieldCheck size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
          Approximate area until you both agree to meet.
          {activityCount > 0
            ? ` ${activityCount} dated ${activityCount === 1 ? "activity" : "activities"} nearby this week.`
            : " Report and block controls are on every row."}
        </p>
      </div>
    </section>
  );
}
