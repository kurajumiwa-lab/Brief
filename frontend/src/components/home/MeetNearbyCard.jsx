import { Link } from "react-router-dom";
import { ArrowRight, MapPin, ShieldCheck, Users } from "lucide-react";

/**
 * MEET NEARBY — the review's fourth Home section.
 *
 * A single, quiet invitation rather than a map. The map is a megabyte of
 * tiles; this card is the promise and the door. It says the part that makes
 * meeting a stranger acceptable: an approximate area first, an exact point
 * only after both people agree, and report/block controls on the way.
 */
export default function MeetNearbyCard({ activityCount = 0 }) {
  return (
    <section
      aria-labelledby="meet-nearby-heading"
      data-testid="meet-nearby"
      className="relative isolate overflow-hidden rounded-2xl bg-brand-600 text-white shadow-sm"
    >
      <div className="wasta-kente" aria-hidden="true" />
      <div className="wasta-weave pointer-events-none absolute inset-0 -z-10 opacity-60" aria-hidden="true" />
      <div className="relative p-5 sm:p-6">
        <p className="flex items-center gap-1.5 text-micro font-bold uppercase tracking-[0.16em] text-gold-300">
          <Users size={13} aria-hidden="true" />
          Meet nearby
        </p>
        <h2 id="meet-nearby-heading" className="mt-2 max-w-md text-xl font-extrabold leading-snug tracking-tight text-white">
          Find people to collaborate, trade or connect with.
        </h2>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-white/85">
          Co-buy, share a delivery or meet up nearby.
          {activityCount > 0
            ? ` ${activityCount} dated ${activityCount === 1 ? "activity is" : "activities are"} on Home this week.`
            : " Your exact location stays private until you both agree to meet."}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link
            to="/network?tab=suggested"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-bold text-brand-800 shadow-sm transition-colors hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            Explore connections
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
          <Link
            to="/nearby"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/30 bg-white/10 px-4 text-xs font-bold text-white transition-colors hover:border-white/60 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <MapPin size={14} aria-hidden="true" />
            Around you
          </Link>
        </div>
        <p className="mt-3 flex items-start gap-1.5 text-micro leading-relaxed text-white/75">
          <ShieldCheck size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
          Approximate area until a meeting is agreed. Report and block controls are on every row.
        </p>
      </div>
    </section>
  );
}