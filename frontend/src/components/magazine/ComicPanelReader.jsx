import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react";
import Media from "@/components/ui/Media";

/** Panel-by-panel reading with keyboard and a real full-screen overlay. */
export default function ComicPanelReader({ item }) {
  const panels = useMemo(() => (item.slides || []).filter((slide) => (
    slide.kind !== "cover" && (slide.media_url || slide.heading || slide.body || slide.bullets?.length)
  )), [item.slides]);
  const [index, setIndex] = useState(0);
  const [fullScreen, setFullScreen] = useState(false);
  const closeRef = useRef(null);
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);
  const triggerRef = useRef(null);
  const triggerButtonRef = useRef(null);

  useEffect(() => { setIndex(0); setFullScreen(false); }, [item.slug]);
  const go = useCallback((direction) => {
    setIndex((current) => Math.max(0, Math.min(panels.length - 1, current + direction)));
  }, [panels.length]);
  const openFullScreen = (event) => {
    triggerRef.current = event.currentTarget;
    setFullScreen(true);
  };

  useEffect(() => {
    const onKey = (event) => {
      const tag = event.target?.tagName?.toLowerCase();
      if (["input", "textarea", "select"].includes(tag)) return;
      if (event.key === "ArrowRight") { event.preventDefault(); go(1); }
      if (event.key === "ArrowLeft") { event.preventDefault(); go(-1); }
      if (event.key === "Escape" && fullScreen) setFullScreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, fullScreen]);
  useEffect(() => {
    if (!fullScreen) return undefined;
    previousFocusRef.current = triggerRef.current || document.activeElement;
    closeRef.current?.focus();
    const trapFocus = (event) => {
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", trapFocus);
    return () => document.removeEventListener("keydown", trapFocus);
  }, [fullScreen]);
  useEffect(() => {
    if (fullScreen || !previousFocusRef.current) return;
    const target = triggerButtonRef.current || previousFocusRef.current;
    target?.focus?.();
    previousFocusRef.current = null;
    triggerRef.current = null;
  }, [fullScreen]);

  if (!panels.length) {
    return <section className="rounded-3xl border border-dashed border-magazine-forest/25 p-6" aria-label="Comic panels"><h2 className="font-display text-2xl">{item.title}</h2><p className="mt-2 text-sm text-magazine-ink/80">This episode has no finished panels to display yet. The publisher can add artwork before publication.</p></section>;
  }
  const panel = panels[Math.min(index, panels.length - 1)];
  const stage = (
    <section
      aria-label={`Comic panel ${index + 1} of ${panels.length}`}
      className={`magazine-panel-stage overflow-hidden rounded-3xl border border-magazine-forest/15 bg-magazine-paper ${fullScreen ? "flex h-full flex-col" : ""}`}
      data-testid="comic-panel-reader"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-magazine-forest/10 px-4 py-3">
        <span className="text-2xs font-bold uppercase tracking-[0.16em] text-magazine-earth-ink">Panel {index + 1} / {panels.length}</span>
        <span className="text-2xs text-magazine-ink/80">{item.episode_number ? `Episode ${item.episode_number}` : "Wasta Comics"}</span>
      </div>
      <div className={`grid min-h-0 flex-1 gap-4 p-4 ${fullScreen ? "md:grid-cols-[minmax(0,1fr)_280px]" : ""}`}>
        <div className="flex min-h-0 items-center justify-center overflow-auto">
          {panel.media_url ? <Media src={panel.media_url} alt={panel.heading || `Comic panel ${index + 1}`} fit className={fullScreen ? "max-h-[70vh] w-full object-contain" : "max-h-[65vh] w-full object-contain"} fallback={<div className="grid aspect-[4/3] w-full place-items-center bg-magazine-gold p-5 text-center font-display text-xl text-magazine-ink">Panel {index + 1}<span className="mt-2 block font-sans text-xs">Artwork could not be loaded</span></div>} /> : <div className="w-full rounded-2xl bg-magazine-ivory p-5"><h2 className="font-display text-2xl font-semibold">{panel.heading || item.title}</h2>{panel.body && <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-magazine-ink/80">{panel.body}</p>}{panel.bullets?.length > 0 && <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">{panel.bullets.map((bullet, bulletIndex) => <li key={bulletIndex}>{bullet}</li>)}</ul>}</div>}
        </div>
        {(panel.heading || panel.body) && panel.media_url && <figcaption className="self-center"><h2 className="font-display text-xl font-semibold">{panel.heading}</h2>{panel.body && <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-magazine-ink/80">{panel.body}</p>}</figcaption>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-magazine-forest/10 px-3 py-3">
        <div className="flex gap-2"><button type="button" onClick={() => go(-1)} disabled={index === 0} className="ds-tap inline-flex items-center gap-1 rounded-full border border-magazine-forest/25 px-3 text-2xs font-bold text-magazine-forest disabled:opacity-40"><ChevronLeft size={15} /> Previous panel</button><button type="button" onClick={() => go(1)} disabled={index >= panels.length - 1} className="ds-tap inline-flex items-center gap-1 rounded-full border border-magazine-forest/25 px-3 text-2xs font-bold text-magazine-forest disabled:opacity-40">Next panel <ChevronRight size={15} /></button></div>
        {fullScreen ? <button ref={closeRef} type="button" onClick={() => setFullScreen(false)} className="ds-tap inline-flex items-center gap-1 rounded-full bg-magazine-forest px-3 text-2xs font-bold text-white"><X size={15} /> Close full screen</button> : <button ref={triggerButtonRef} type="button" onClick={openFullScreen} className="ds-tap inline-flex items-center gap-1 rounded-full border border-magazine-forest/25 px-3 text-2xs font-bold text-magazine-forest"><Maximize2 size={15} /> Full screen</button>}
      </div>
      <p className="px-4 pb-3 text-2xs text-magazine-ink/80">Use the left and right arrow keys to move between panels.</p>
    </section>
  );
  if (!fullScreen) return stage;
  return <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Full-screen comic reader" className="fixed inset-0 z-[100] overflow-auto bg-magazine-dark p-3 text-magazine-ink sm:p-6">{stage}</div>;
}
