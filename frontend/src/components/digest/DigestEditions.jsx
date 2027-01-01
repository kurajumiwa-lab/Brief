import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, FileText } from "lucide-react";
import { digestAPI } from "@/lib/api";

/**
 * Condensed reads — condensed long-form reads, wrapped in a horizontal
 * snap carousel (the person's word, 2027-01-01: keep the shelves, wrap
 * them). One card viewport shows the next read peeking at the edge, so
 * the shelf reads as a shelf you swipe along, not a stack of rows you
 * scroll past. Each card opens a first-class read at /digest/:id with
 * its source credited. Renders NOTHING when there are none published.
 */
export default function DigestEditions() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    let alive = true;
    digestAPI
      .items({ kind: "brief_edition", limit: 6 })
      .then((res) => alive && setItems(res.data?.items || []))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, []);

  if (!items.length) return null;

  return (
    <div data-testid="digest-editions" className="mt-4">
      <div className="flex items-center gap-1.5 px-1 text-2xs font-semibold uppercase tracking-[0.14em] text-ink-4">
        <FileText size={12} aria-hidden="true" />
        Condensed reads
      </div>
      <div className="-mx-4 mt-2.5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 no-scrollbar sm:-mx-1 sm:px-1">
        {items.map((item) => (
          <Link
            key={item.id}
            to={`/digest/${item.id}`}
            data-testid="digest-card"
            className="ds-focus flex w-56 shrink-0 snap-start flex-col rounded-2xl border border-edge-1 bg-surface-1 p-4 shadow-sm transition-colors hover:border-brand-500 sm:w-64"
          >
            <span className="text-micro font-bold uppercase tracking-[0.14em] text-brand-700 dark:text-brand-300">
              Condensed read
            </span>
            <h4 className="mt-2 line-clamp-3 text-sm font-bold leading-snug text-ink-1">{item.title}</h4>
            <p className="mt-1.5 line-clamp-3 flex-1 text-xs leading-relaxed text-ink-3">{item.body}</p>
            <span className="mt-3 flex items-center justify-between gap-2 border-t border-edge-1 pt-2.5">
              <span className="truncate text-2xs text-ink-4">Source: {item.source_name}</span>
              <span className="inline-flex shrink-0 items-center gap-1 text-2xs font-bold text-brand-700 dark:text-brand-300">
                Read <ArrowRight size={11} aria-hidden="true" />
              </span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
