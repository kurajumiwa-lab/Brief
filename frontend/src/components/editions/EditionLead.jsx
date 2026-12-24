import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import {
  categoryLabel,
  CATEGORY_BY_KEY,
  disclosureFor,
  editionMeta,
  PUBLICATION_BY_KEY,
  subjectName,
  themeFor,
} from "@/lib/editions";

/**
 * THE STORY LAYER — an edition where the home feed can never miss it.
 * ============================================================================
 *
 * The drift is the news card sitting IN the feed: a category tag, a headline
 * that earns the tap, and the small print that tells you what you are opening
 * — never a full-screen takeover. Wasta's version is one slim card per story:
 *
 *   · the tone plate is a designed cover that costs no data — the publisher's
 *     tone and the category's own icon, never a grey box;
 *   · the eyebrow names the desk it belongs to (The Enterprise Journal) or,
 *     with no desk, the kind of record it is attached to;
 *   · the parts dots say this is a multi-slide read before anyone opens it;
 *   · the trust distinction is visible on the card itself: Editorial ·
 *     Independent voice, or Sponsored · Paid partnership — one glance, no
 *     policy reading required;
 *   · a product-linked edition wears its live record's name as a chip, so the
 *     article and the thing it is about are one tap apart.
 *
 * The whole card opens the reader (`/editions/:slug`); the subject chip is a
 * real second door and sits above the stretched link. Nothing here invents a
 * count: the dots are the edition's own slides, the age is its publish time.
 */

function PartDots({ count }) {
  const dots = Math.max(1, Math.min(count || 1, 8));
  return (
    <span className="flex items-center gap-1" aria-hidden="true">
      {Array.from({ length: dots }, (_, index) => (
        <span
          key={index}
          className={`h-1 rounded-full ${index === 0 ? "w-3 bg-ink-3" : "w-1 bg-ink-3/50"}`}
        />
      ))}
    </span>
  );
}

function publishAge(edition) {
  const at = edition.published_at ? new Date(edition.published_at) : null;
  if (!at || Number.isNaN(at.getTime())) return "";
  const days = Math.floor((Date.now() - at.getTime()) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return at.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function TonePlate({ edition }) {
  const theme = themeFor(edition.cover_tone);
  const Icon = CATEGORY_BY_KEY[edition.category]?.icon;
  return (
    <span
      className={`flex w-16 shrink-0 items-start justify-center self-stretch pt-3 sm:w-20 ${theme.stage}`}
      aria-hidden="true"
    >
      {Icon ? <Icon size={20} className={theme.muted} /> : null}
    </span>
  );
}

export function EditionLead({ edition, compact = false }) {
  // `compact` (the unified home, 2026-12-24): the redesign's horizontal
  // image-and-text story card — same facts (label, headline, trust
  // distinction, slides), one line less of summary. The story still stands
  // out in the feed; it simply stops spending a banner's height on it.
  const disclosure = disclosureFor(edition);
  const publication = PUBLICATION_BY_KEY[edition.section];
  const subject = edition.subject;
  const subjectLinked = Boolean(subject && subject.url && edition.category !== "sponsored");

  return (
    <article
      className="relative flex overflow-hidden rounded-2xl bg-surface-1 shadow-sm"
      data-testid="story-lead"
    >
      <TonePlate edition={edition} />
      <div className={compact ? "min-w-0 flex-1 px-3 py-2.5" : "min-w-0 flex-1 px-3.5 py-3"}>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="rounded-full bg-brand-50 px-2 py-0.5 text-micro font-bold uppercase tracking-[0.12em] text-brand-800">
            {categoryLabel(edition.category)}
          </span>
          {publication && (
            <span className="truncate text-2xs font-semibold text-ink-3">
              {publication.name}
            </span>
          )}
          {disclosure.sponsored && (
            <span
              className="rounded-full border border-gold-400/60 px-2 py-0.5 text-micro font-bold uppercase tracking-[0.1em] text-gold-700"
              data-testid="story-sponsored"
            >
              Sponsored · Paid partnership
            </span>
          )}
        </p>
        <h3 className={`mt-1.5 font-bold leading-snug text-ink-1 ${compact ? "text-sm" : "text-base"}`}>
          <Link
            to={`/editions/${edition.slug}`}
            className="ds-focus after:absolute after:inset-0"
            data-testid="story-lead-link"
          >
            {edition.title}
          </Link>
        </h3>
        {edition.summary && (
          <p className={`mt-1 text-xs leading-relaxed text-ink-3 ${compact ? "line-clamp-1" : "line-clamp-2"}`}>
            {edition.summary}
          </p>
        )}
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-ink-4">
          <PartDots count={edition.slide_count} />
          <span>{editionMeta(edition)}</span>
          {publishAge(edition) && <span aria-hidden="true">·</span>}
          <span>{publishAge(edition)}</span>
          {edition.publisher?.name && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{edition.publisher.name}</span>
            </>
          )}
          {!disclosure.sponsored && (
            <span className="text-ink-4/80">Editorial · Independent voice</span>
          )}
        </p>
        {subjectLinked && (
          <a
            href={subject.url}
            title={subject.title || undefined}
            aria-label={`View ${subjectName(subject)}`}
            className="relative z-[1] mt-2 inline-flex max-w-full items-center gap-1 rounded-full border border-edge-2 bg-surface-0 px-2.5 py-1 text-2xs font-semibold text-ink-2 transition-colors hover:border-brand-500 hover:text-brand-700"
            data-testid="story-subject"
          >
            <span className="truncate">{subject.title || subjectName(subject)}</span>
            <ArrowRight size={11} aria-hidden="true" />
          </a>
        )}
      </div>
    </article>
  );
}

/** The follow-up stories: one slim line each, the same honesty, less weight. */
export function EditionRow({ edition }) {
  const disclosure = disclosureFor(edition);
  return (
    <li className="relative flex items-center gap-2.5 px-3.5 py-2.5" data-testid="story-row">
      <span
        className="h-2 w-2 shrink-0 rounded-full bg-brand-600"
        aria-hidden="true"
        data-tone={edition.cover_tone || "forest"}
      />
      <span className="min-w-0 flex-1">
        <Link
          to={`/editions/${edition.slug}`}
          className="ds-focus line-clamp-1 text-xs font-bold text-ink-1 after:absolute after:inset-0"
        >
          {edition.title}
        </Link>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-2xs text-ink-4">
          <span>{categoryLabel(edition.category)}</span>
          <span aria-hidden="true">·</span>
          <span>{editionMeta(edition)}</span>
          {edition.publisher?.name && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{edition.publisher.name}</span>
            </>
          )}
          {disclosure.sponsored && (
            <span
              className="rounded-full border border-gold-400/60 px-1.5 py-0.5 text-micro font-bold uppercase tracking-[0.08em] text-gold-700"
              data-testid="story-sponsored"
            >
              Sponsored
            </span>
          )}
        </span>
      </span>
    </li>
  );
}
