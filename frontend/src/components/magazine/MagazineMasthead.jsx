import { ArrowRight, PenLine } from "lucide-react";
import { Link } from "react-router-dom";
import { MAGAZINE_DEPARTMENTS } from "@/lib/magazine";

/** The independent editorial identity, while Wasta remains the parent brand. */
export default function MagazineMasthead({ compact = false }) {
  return (
    <header className="bg-magazine-dark text-magazine-cream" data-testid="magazine-masthead">
      <div className="mx-auto max-w-6xl px-4 pb-6 pt-5 sm:px-6 sm:pb-8 sm:pt-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link to="/" className="text-2xs font-bold uppercase tracking-[0.2em] text-magazine-gold hover:underline">
              Wasta · the right connections
            </Link>
            <p className="mt-3 font-display text-3xl font-bold leading-none tracking-tight sm:text-5xl">
              Wasta Magazine
            </p>
            <p className="mt-2 text-xs font-bold uppercase tracking-[0.16em] text-magazine-cream/80 sm:text-sm">
              Ideas. Stories. Laughter. Perspectives.
            </p>
          </div>
          <Link to="/magazine/publish" className="ds-cta !bg-magazine-gold !text-magazine-charcoal">
            <PenLine size={15} aria-hidden="true" /> Publish with Wasta Magazine
          </Link>
        </div>
        {!compact && (
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-magazine-cream/75">
            The African Network of Stories, Ideas &amp; Culture.
          </p>
        )}
        <nav aria-label="Magazine departments" className="mt-5 flex gap-2 overflow-x-auto pb-1">
          {MAGAZINE_DEPARTMENTS.map((department) => (
            <Link
              key={department.key}
              to={`/magazine/department/${department.key}`}
              className="shrink-0 rounded-full border border-magazine-cream/25 px-3 py-1.5 text-2xs font-bold text-magazine-cream transition-colors hover:bg-magazine-cream hover:text-magazine-dark"
            >
              {department.shortName}
            </Link>
          ))}
          <Link to="/magazine" className="flex shrink-0 items-center gap-1 rounded-full px-2 py-1.5 text-2xs font-bold text-magazine-gold">
            Cover <ArrowRight size={12} aria-hidden="true" />
          </Link>
        </nav>
      </div>
    </header>
  );
}
