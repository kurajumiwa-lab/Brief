import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { digestAPI } from "@/lib/api";

/**
 * A Brief Edition, read in full: condensed long-form with its source credited
 * at the bottom of every read — the digest never pretends to be the source.
 * Free to read, always (the Editions binding).
 */
export default function BriefPage() {
  const { id } = useParams();
  const [item, setItem] = useState(null);
  const [state, setState] = useState("loading");

  useEffect(() => {
    let alive = true;
    setState("loading");
    digestAPI
      .item(id)
      .then((res) => {
        if (!alive) return;
        setItem(res.data);
        setState("ok");
      })
      .catch(() => alive && setState("missing"));
    return () => {
      alive = false;
    };
  }, [id]);

  return (
    <div data-testid="brief-page" className="mx-auto w-full max-w-2xl px-4 py-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-[12px] font-medium text-zinc-500 hover:text-zinc-800"
      >
        <ArrowLeft size={14} aria-hidden="true" /> Back
      </Link>

      {state === "loading" && (
        <p className="mt-8 text-center text-sm text-zinc-400">Opening the read…</p>
      )}

      {state === "missing" && (
        <div className="mt-8 text-center">
          <p className="text-sm font-semibold text-zinc-800">This read is not published.</p>
          <Link to="/" className="mt-2 inline-block text-sm font-semibold text-emerald-700">
            Go home
          </Link>
        </div>
      )}

      {state === "ok" && item && (
        <article className="mt-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
            Brief Edition
          </p>
          <h1 className="mt-2 text-2xl font-bold leading-tight text-zinc-900">{item.title}</h1>
          <div className="mt-4 space-y-4 text-[15px] leading-relaxed text-zinc-700">
            {(item.body || "")
              .split(/(?<=\.)\s+(?=[A-Z])/)
              .reduce((paras, sentence, i) => {
                if (i % 4 === 0) paras.push([]);
                paras[paras.length - 1].push(sentence);
                return paras;
              }, [])
              .map((para, i) => (
                <p key={i}>{para.join(" ")}</p>
              ))}
          </div>
          <div className="mt-8 rounded-2xl border border-stone-200 bg-stone-50 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
              Source
            </p>
            <p className="mt-1 text-[13px] text-zinc-700">
              {item.source_url ? (
                <a
                  href={item.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-700"
                >
                  {item.source_name} <ExternalLink size={12} aria-hidden="true" />
                </a>
              ) : (
                <span className="font-semibold">{item.source_name}</span>
              )}
            </p>
            <p className="mt-1 text-[12px] text-zinc-500">
              Distilled by the Brief desks — distilled, never distorted.
            </p>
          </div>
        </article>
      )}
    </div>
  );
}
