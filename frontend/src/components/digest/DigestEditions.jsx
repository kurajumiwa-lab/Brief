import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FileText } from "lucide-react";
import { digestAPI } from "@/lib/api";

/**
 * Brief Editions — condensed long-form reads, in the feed as quiet rows.
 * Each opens a first-class read at /digest/:id with its source credited.
 * Renders NOTHING when there are none published.
 */
export default function DigestEditions() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    let alive = true;
    digestAPI
      .items({ kind: "brief_edition", limit: 3 })
      .then((res) => alive && setItems(res.data?.items || []))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, []);

  if (!items.length) return null;

  return (
    <div data-testid="digest-editions" className="mt-4">
      <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
        <FileText size={12} aria-hidden="true" />
        Brief Editions
      </div>
      <div className="mt-2 grid gap-2">
        {items.map((item) => (
          <Link
            key={item.id}
            to={`/digest/${item.id}`}
            className="rounded-2xl border border-stone-200 bg-white p-3.5 transition-colors hover:border-zinc-400"
          >
            <h4 className="text-[13.5px] font-bold leading-snug text-zinc-900">{item.title}</h4>
            <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-zinc-500">{item.body}</p>
            <p className="mt-1.5 text-[11px] text-zinc-400">Source: {item.source_name} · Read</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
