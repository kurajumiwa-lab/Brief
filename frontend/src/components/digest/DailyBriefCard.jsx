import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { digestAPI } from "@/lib/api";

/**
 * A brief a day — one useful business fact, in the feed's editorial movement.
 * Renders NOTHING when the desk has nothing published today: silence is
 * honest, and no counter is ever empty. The source always rides along — the
 * digest never pretends to be the source.
 */
export default function DailyBriefCard() {
  const [brief, setBrief] = useState(null);

  useEffect(() => {
    let alive = true;
    digestAPI
      .today()
      .then((res) => alive && setBrief(res.data?.brief || null))
      .catch(() => alive && setBrief(null));
    return () => {
      alive = false;
    };
  }, []);

  if (!brief) return null;

  return (
    <article
      data-testid="daily-brief"
      className="mt-4 rounded-2xl border border-stone-200 bg-white p-4"
    >
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
        <BookOpen size={13} aria-hidden="true" />
        A brief a day
      </div>
      <h3 className="mt-1.5 text-[15px] font-bold leading-snug text-zinc-900">
        {brief.title}
      </h3>
      <p className="mt-1.5 line-clamp-4 text-[13px] leading-relaxed text-zinc-600">
        {brief.body}
      </p>
      <p className="mt-2.5 text-[11px] text-zinc-400">
        Source:{" "}
        {brief.source_url ? (
          <a
            href={brief.source_url}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-zinc-500 underline decoration-zinc-300 underline-offset-2"
          >
            {brief.source_name}
          </a>
        ) : (
          <span className="font-medium text-zinc-500">{brief.source_name}</span>
        )}
        {brief.kind === "brief_edition" && (
          <>
            {" · "}
            <Link to={`/digest/${brief.id}`} className="font-semibold text-emerald-700">
              Read
            </Link>
          </>
        )}
      </p>
    </article>
  );
}
