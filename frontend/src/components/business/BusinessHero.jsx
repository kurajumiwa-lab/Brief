import { Link } from "react-router-dom";
import { Plus } from "lucide-react";

/**
 * THE DIRECTORY'S OPENING — a photograph, a sentence, and one way in.
 *
 * The banner is atmosphere, so it carries no alternative text: the heading
 * beside it already says what this is. Wasta's own colours sit over it (a
 * forest wash from the left, where the text is), so the screen still reads as
 * Wasta rather than as whatever the photograph happens to be.
 */
export default function BusinessHero() {
  return (
    <section
      className="relative overflow-hidden rounded-[1.5rem] border border-edge-1 bg-brand-900 text-white shadow-sm"
      aria-labelledby="business-discovery-heading"
      data-testid="business-hero"
    >
      <img
        src="/business/hero.jpg"
        alt=""
        className="absolute inset-0 h-full w-full object-cover"
        loading="eager"
        decoding="async"
      />
      <div
        className="absolute inset-0 bg-gradient-to-r from-brand-900/95 via-brand-900/75 to-brand-900/25"
        aria-hidden="true"
      />
      <div className="relative space-y-3 p-5 sm:p-7">
        <p className="text-2xs font-bold uppercase tracking-[0.14em] text-brand-100">Wasta · Discover</p>
        <h2 id="business-discovery-heading" className="max-w-xl text-xl font-black tracking-tight sm:text-2xl">
          Discover businesses and services
        </h2>
        <p className="max-w-xl text-sm leading-relaxed text-white/90">
          Find something you need from businesses and independent service providers near you.
        </p>
        <Link
          to="/you/page"
          className="inline-flex items-center gap-1.5 rounded-full bg-surface-1 px-3.5 py-2 text-xs font-bold text-brand-800 shadow-sm transition-colors hover:bg-white"
        >
          <Plus size={14} aria-hidden="true" />
          List your business
        </Link>
      </div>
    </section>
  );
}
