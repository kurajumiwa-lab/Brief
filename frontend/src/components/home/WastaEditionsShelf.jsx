import { useState } from "react";
import { BookOpen, Layers } from "lucide-react";
import ShelfHeader from "@/components/home/ShelfHeader";
import DeckPlate from "@/components/decks/DeckPlate";
import DeckReader from "@/components/decks/DeckReader";
import { EDITIONS, TOPICS } from "@/lib/marketingDecks";

/**
 * SHELF 06 — WASTA EDITIONS.
 *
 * The review places editorial *below the fold*, as the last shelf, and calls it
 * an editorial shelf rather than a marketing asset library. So this is no longer
 * a framed card called "Marketing decks" with a description of what a deck is:
 * it is a quiet rail of editions — cover, topic, title — and opening one reads
 * it. Adding your own decks lives in the business workspace, because that is
 * marketing, not discovery.
 *
 * The rail is one of the few places the review allows a warm gold accent: the
 * topic label, sparingly, so editorial is visually distinct from commerce.
 *
 * It shows the PUBLISHED editions only. A deck someone added to their own
 * device is marketing material, so it appears in the business workspace with
 * the rest of the marketing tools — Home carries the editorial, not the
 * back office.
 */
const RAIL = 8;

export default function WastaEditionsShelf({ accountId }) {
  const [reading, setReading] = useState(null);
  const editions = EDITIONS.slice(0, RAIL);
  if (editions.length === 0) return null;

  return (
    <section aria-labelledby="editions-heading" data-testid="wasta-editions">
      <ShelfHeader
        id="editions-heading"
        eyebrow="Shelf 06 · Editorial"
        title="Wasta Editions"
        sentence="Field guides and product stories from the network."
      />

      <ul className="-mx-4 mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 no-scrollbar sm:-mx-1 sm:px-1">
        {editions.map((card) => (
          <li key={card.id} className="w-[240px] shrink-0 snap-start">
            <button
              type="button"
              aria-label={`Read ${card.title}`}
              aria-haspopup="dialog"
              onClick={() => setReading(card)}
              className="ds-focus group block w-full overflow-hidden rounded-2xl text-left"
            >
              {/* Editorial cards are unframed: the cover is the card. */}
              <span className="block overflow-hidden rounded-2xl">
                <DeckPlate title={card.title} category={card.category} image={card.cover} />
              </span>
              <span className="mt-2 flex items-center gap-1 text-micro font-bold uppercase tracking-[0.12em] text-gold-700 dark:text-gold-300">
                <Layers size={11} aria-hidden="true" />
                {TOPICS[card.category]?.label || "Edition"}
              </span>
              <span className="mt-0.5 block line-clamp-2 text-sm font-bold leading-snug text-ink-1">
                {card.title}
              </span>
              <span className="mt-1 flex items-center gap-1 text-2xs text-ink-4">
                <BookOpen size={11} aria-hidden="true" />
                {card.count} {card.count === 1 ? "slide" : "slides"}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {reading && (
        <DeckReader
          key={reading.id}
          card={reading}
          accountId={accountId}
          onClose={() => setReading(null)}
          onRemove={() => setReading(null)}
        />
      )}
    </section>
  );
}
