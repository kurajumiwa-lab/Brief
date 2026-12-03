import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import ShelfHeader from "@/components/home/ShelfHeader";
import EditionCover from "@/components/editions/EditionCover";
import { editionsAPI } from "@/lib/api";
import { categoryLabel, editionMeta } from "@/lib/editions";

/**
 * SHELF 06 — WASTA EDITIONS.
 *
 * Editorial stays below the fold, as the review asked, but it is no longer a
 * library of files: it is the same public feed the discovery screen shows,
 * eight covers of it. A tap opens the edition in the immersive viewer, not a
 * dialog with a download in it.
 *
 * The shelf renders whether or not the feed has loaded, because Home's shape
 * must not depend on a network answer. An empty feed is an invitation to
 * publish the first one — which is the honest state of a new space, and a
 * better thing to show than a row of borrowed placeholders.
 *
 * The bundled marketing decks did not move here. They are marketing material
 * and stay in the business workspace with the rest of the marketing tools.
 */
const RAIL = 8;

export default function WastaEditionsShelf() {
  const [items, setItems] = useState(null);

  useEffect(() => {
    let live = true;
    editionsAPI
      .feed({ limit: RAIL })
      .then(({ data }) => { if (live) setItems(data.items); })
      .catch(() => { if (live) setItems([]); });
    return () => { live = false; };
  }, []);

  return (
    <section aria-labelledby="editions-heading" data-testid="wasta-editions">
      <ShelfHeader
        id="editions-heading"
        eyebrow="Shelf 06 · Editorial"
        title="Wasta Editions"
        sentence="Stories, events and offers published by people on the network."
        to="/editions"
      />

      {items === null && (
        <ul aria-hidden="true" className="-mx-4 mt-3 flex gap-3 overflow-hidden px-4 sm:-mx-1 sm:px-1">
          {[0, 1, 2].map((n) => (
            <li key={n} className="w-[150px] shrink-0">
              <span className="block aspect-[4/5] animate-pulse rounded-2xl bg-surface-2" />
              <span className="mt-2 block h-3 w-2/3 animate-pulse rounded bg-surface-2" />
            </li>
          ))}
        </ul>
      )}

      {items?.length > 0 && (
        <ul className="-mx-4 mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 no-scrollbar sm:-mx-1 sm:px-1">
          {items.map((edition) => (
            <li key={edition.id} className="w-[150px] shrink-0 snap-start sm:w-[168px]">
              <Link to={`/editions/${edition.slug}`} className="ds-focus group block">
                <EditionCover
                  title={edition.title}
                  coverUrl={edition.cover_url}
                  tone={edition.cover_tone}
                  category={edition.category}
                  compact
                  className="aspect-[4/5] rounded-2xl transition-transform duration-2 group-hover:-translate-y-0.5"
                />
                {/* Editorial is visually distinct from commerce: the category
                    label carries the gold accent, sparingly. */}
                <span className="mt-2 block text-micro font-bold uppercase tracking-[0.12em] text-gold-700 dark:text-gold-300">
                  {categoryLabel(edition.category)}
                </span>
                <span className="mt-0.5 block line-clamp-2 text-sm font-bold leading-snug text-ink-1">
                  {edition.title}
                </span>
                <span className="mt-1 block truncate text-2xs text-ink-4">
                  {edition.publisher?.name} · {editionMeta(edition)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {items?.length === 0 && (
        <div className="ds-panel mt-3 flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="max-w-md text-xs leading-relaxed text-ink-3">
            No editions have been published yet. Pick a template, attach it to something you already
            have on Wasta, and the facts come with it.
          </p>
          <Link to="/editions/new" className="ds-cta-secondary">
            <Plus size={15} aria-hidden="true" /> Publish the first one
          </Link>
        </div>
      )}
    </section>
  );
}
