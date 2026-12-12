import { Link } from "react-router-dom";
import EditionCover from "@/components/editions/EditionCover";
import { categoryLabel, disclosureFor, editionMeta } from "@/lib/editions";

/**
 * ONE EDITION IN THE FEED — a cover, a category, a title, a publisher.
 *
 * Nothing else. An edition is judged by its cover the way a magazine is, and
 * the two facts a reader needs before opening one are who made it and what it
 * is about. Price, distance and counts belong to the record the edition is
 * attached to, and are read there.
 */
export default function EditionCard({ edition }) {
  return (
    <Link to={`/editions/${edition.slug}`} className="ds-focus group block">
      <EditionCover
        title={edition.title}
        coverUrl={edition.cover_url}
        tone={edition.cover_tone}
        category={edition.category}
        className="aspect-[4/5] rounded-2xl transition-transform duration-2 group-hover:-translate-y-0.5"
      />
      <p className="mt-2 text-micro font-bold uppercase tracking-[0.12em] text-gold-700 dark:text-gold-300">
        {categoryLabel(edition.category)}
      </p>
      <p className="mt-0.5 line-clamp-2 text-sm font-bold leading-snug text-ink-1">{edition.title}</p>
      <p className="mt-1 truncate text-2xs text-ink-4">
        {edition.publisher?.name} · {editionMeta(edition)}
      </p>
      {disclosureFor(edition).sponsored && (
        <p className="mt-1 text-2xs font-bold uppercase tracking-[0.1em] text-ink-4">
          Sponsored · Paid partnership
        </p>
      )}
    </Link>
  );
}
