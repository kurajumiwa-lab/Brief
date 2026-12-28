import { ArrowRight, PenLine } from "lucide-react";
import { Link } from "react-router-dom";
import MagazineCard from "@/components/magazine/MagazineCard";
import { MAGAZINE_DEPARTMENTS } from "@/lib/magazine";

/**
 * The home's magazine movement. Published magazine records share Editions
 * rows underneath, but this shelf only receives the magazine's own feed.
 */
export default function WastaMagazineShelf({ items = [], cover = null }) {
  const [lead, ...rest] = items;
  return (
    <section aria-labelledby="home-magazine-heading" data-testid="feed-magazine" className="overflow-hidden rounded-3xl bg-magazine-cream p-4 text-magazine-charcoal sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-magazine-terracotta-ink">Wasta Magazine</p>
          <h2 id="home-magazine-heading" className="mt-1 font-display text-2xl font-bold leading-tight sm:text-3xl">
            The African Stories Network.
          </h2>
        </div>
        <Link
          to={cover?.target || "/magazine"}
          aria-label={cover?.heroLabel || "Open Wasta Magazine"}
          className="inline-flex items-center gap-1 text-2xs font-bold text-magazine-forest hover:underline"
          data-testid={cover ? `bookmark-${cover.key}` : "magazine-see-all"}
        >
          Open the magazine <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>
      <p className="mt-2 max-w-2xl text-xs leading-relaxed text-magazine-charcoal/80">
        Ideas, stories, laughter and perspectives — from the people and places that make Wasta.
      </p>

      <div className="mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="Magazine departments">
        {MAGAZINE_DEPARTMENTS.map((department) => (
          <Link key={department.key} to={`/magazine/department/${department.key}`} className="shrink-0 rounded-full bg-magazine-forest px-3 py-1.5 text-2xs font-bold text-white hover:bg-magazine-dark">
            {department.shortName}
          </Link>
        ))}
      </div>

      <div data-testid="feed-magazine-content" className="contents">
        {lead ? (
          <div className="mt-5 grid gap-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <MagazineCard item={lead} variant="feature" />
            <div className="min-w-0">
              {rest.length > 0 && (
                <div className="rounded-2xl bg-white/65 p-2">
                  {rest.slice(0, 3).map((item) => <MagazineCard key={item.id || item.slug} item={item} variant="row" />)}
                </div>
              )}
              <Link to="/magazine/publish" className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-magazine-forest px-4 text-xs font-bold text-white">
                <PenLine size={14} aria-hidden="true" /> Publish with Wasta Magazine
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-5 rounded-2xl border border-magazine-forest/20 bg-white/55 p-4">
            <p className="font-display text-xl font-semibold">The next cover is waiting for a writer.</p>
            <p className="mt-1 text-xs leading-relaxed text-magazine-charcoal/80">
              No stories are being invented here. Open the magazine or publish the first real story.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to="/magazine" className="ds-cta-secondary !border-magazine-forest/30 !text-magazine-forest">Read the magazine</Link>
              <Link to="/magazine/publish" className="ds-cta !bg-magazine-forest">Publish a story</Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
