import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Heart } from "lucide-react";
import { bodyAPI } from "@/lib/api";

/**
 * PULSE — the heartbeat line, on Home.
 *
 * The heart circulates opportunities through the network every quarter hour
 * (near home first, but never near-only). This strip is its surface: a single
 * quiet line with the real count of what is circulating and how much reached
 * home versus afar in the last day.
 *
 * Empty means invisible: when nothing circulates, the body renders nothing —
 * a counter that says zero is furniture, not life. Errors also stay silent
 * here; the heartbeat is a comfort, not a chore.
 */
export default function PulseStrip() {
  const [pulse, setPulse] = useState(null);

  useEffect(() => {
    let alive = true;
    bodyAPI
      .pulse()
      .then((res) => {
        if (alive) setPulse(res?.data ?? res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const circulating = (pulse?.circulating?.opportunities || 0) + (pulse?.circulating?.requests || 0);
  const near = pulse?.last_24h?.near_home || 0;
  const afar = pulse?.last_24h?.from_afar || 0;
  if (!circulating && !near && !afar) return null;

  return (
    <div
      data-testid="pulse-strip"
      className="flex items-center gap-2 rounded-btn border border-edge-1 bg-surface-1 px-3 py-2"
    >
      <span className="relative flex h-4 w-4 shrink-0 items-center justify-center text-brand-600" aria-hidden="true">
        <Heart size={13} className="pulse-beat" fill="currentColor" />
      </span>
      <p className="min-w-0 flex-1 truncate text-2xs text-ink-2">
        <span className="font-bold text-ink-1">{circulating}</span>{" "}
        {circulating === 1 ? "opportunity" : "opportunities"} circulating
        {(near > 0 || afar > 0) && (
          <span className="text-ink-3">
            {" · "}
            {near} near home
            {afar > 0 && `, ${afar} from afar`}
          </span>
        )}
      </p>
      <Link
        to="/browse"
        className="shrink-0 text-2xs font-bold text-brand-700 hover:text-brand-800"
      >
        See work
      </Link>
    </div>
  );
}
