import { Link } from "react-router-dom";
import { ArrowUpRight, Check, Volume2 } from "lucide-react";
import Media from "@/components/ui/Media";
import { categoryLabel, isExternal, subjectName, themeFor } from "@/lib/editions";

/**
 * ONE SLIDE.
 *
 * The whole viewer is this component, six ways. A deck is not a document with
 * pages; it is six kinds of slide a person can hold in their head — a cover,
 * a scene, a list, a file, a line, and the next step — and the templates are
 * only arrangements of them.
 *
 * Two rules the product depends on:
 *
 *   · **The attached record is shown, not described.** The facts on the last
 *     slide come from the event, table, page, service or group itself, read
 *     when the edition is opened. The publisher never typed them, and they
 *     cannot go stale.
 *
 *   · **A closed record does not pretend.** A co-buy whose window has passed
 *     says so, and its button is gone. The alternative — a button that opens
 *     a list the table is no longer on — is worse than no button.
 */
export default function SlideView({ slide, edition, onTap }) {
  const theme = themeFor(edition.cover_tone);
  const subject = edition.subject;
  const heading = slide.heading || (slide.kind === "cover" ? edition.title : "");

  return (
    // `my-auto` rather than `justify-center`: a long slide still centres, and
    // when it is taller than the screen its first line is still reachable.
    <div className="flex h-full w-full flex-col overflow-y-auto px-6 py-4 sm:px-10">
      <div className="mx-auto my-auto w-full max-w-md">
        {slide.kind === "cover" && (
          <Cover slide={slide} edition={edition} theme={theme} heading={heading} subject={subject} />
        )}
        {slide.kind === "story" && (
          <>
            <Heading>{heading}</Heading>
            {slide.body && <Body theme={theme}>{slide.body}</Body>}
            <SlideMedia slide={slide} theme={theme} />
          </>
        )}
        {slide.kind === "list" && (
          <>
            <Heading>{heading}</Heading>
            <ul className="mt-4 space-y-2.5">
              {(slide.bullets || []).map((line, i) => (
                <li key={`${i}-${line}`} className="flex items-start gap-2.5 text-base leading-snug">
                  <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${theme.chip}`} aria-hidden="true">
                    <Check size={12} />
                  </span>
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            {slide.body && <Body theme={theme}>{slide.body}</Body>}
          </>
        )}
        {slide.kind === "media" && (
          <>
            <Heading>{heading}</Heading>
            <SlideMedia slide={slide} theme={theme} />
            {slide.body && <Body theme={theme}>{slide.body}</Body>}
          </>
        )}
        {slide.kind === "quote" && (
          <figure>
            <span className={`block h-1 w-10 rounded-full ${theme.rule}`} aria-hidden="true" />
            <blockquote className="mt-4 font-display text-2xl font-semibold leading-snug sm:text-3xl">
              {slide.body || heading}
            </blockquote>
            {slide.body && heading && (
              <figcaption className={`mt-3 text-xs font-semibold ${theme.muted}`}>{heading}</figcaption>
            )}
          </figure>
        )}
        {slide.kind === "action" && (
          <>
            <Heading>{heading}</Heading>
            {slide.body && <Body theme={theme}>{slide.body}</Body>}
            <SubjectFacts subject={subject} theme={theme} />
            <CallToAction slide={slide} theme={theme} onTap={onTap} />
            {subject?.state === "closed" && !slide.cta_url && (
              <p className={`mt-4 text-xs font-semibold ${theme.muted}`} role="status">
                This {subjectName(subject)} has closed.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Cover({ slide, edition, theme, heading, subject }) {
  return (
    <>
      {slide.media_url && <SlideMedia slide={slide} theme={theme} />}
      <p className={`text-micro font-bold uppercase tracking-[0.16em] ${theme.muted}`}>
        {categoryLabel(edition.category)}
      </p>
      <h1 className="mt-3 font-display text-3xl font-semibold leading-[1.1] tracking-tight sm:text-4xl">
        {heading}
      </h1>
      {slide.body && <Body theme={theme}>{slide.body}</Body>}
      {!slide.body && edition.summary && <Body theme={theme}>{edition.summary}</Body>}
      {edition.publisher?.name && (
        <p className={`mt-5 flex items-center gap-2 text-xs font-semibold ${theme.muted}`}>
          <span className={`grid h-7 w-7 place-items-center rounded-full text-2xs font-bold ${theme.chip}`} aria-hidden="true">
            {edition.publisher.name.slice(0, 1)}
          </span>
          {edition.publisher.name}
        </p>
      )}
      {subject && subject.kind !== "sponsored" && subject.title && (
        <p className={`mt-4 inline-block rounded-full px-3 py-1 text-2xs font-semibold ${theme.chip}`}>
          About {subject.title}
        </p>
      )}
    </>
  );
}

function Heading({ children }) {
  if (!children) return null;
  return (
    <h2 className="font-display text-2xl font-semibold leading-tight tracking-tight sm:text-[1.75rem]">
      {children}
    </h2>
  );
}

function Body({ theme, children }) {
  return (
    <p className={`mt-3 whitespace-pre-line text-base leading-relaxed ${theme.muted}`}>{children}</p>
  );
}

function SlideMedia({ slide, theme }) {
  if (!slide.media_url) return null;
  if (slide.media_kind === "audio") {
    return (
      <div className={`mt-4 rounded-2xl p-4 ${theme.panel}`}>
        <p className="flex items-center gap-2 text-2xs font-bold uppercase tracking-[0.12em]">
          <Volume2 size={14} aria-hidden="true" /> Listen
        </p>
        {/* Keyed by the file so moving slides stops the one that was playing. */}
        <audio key={slide.media_url} controls preload="metadata" src={slide.media_url} className="mt-2 w-full" />
      </div>
    );
  }
  if (slide.media_kind === "video") {
    return (
      <video
        key={slide.media_url}
        controls
        playsInline
        preload="metadata"
        src={slide.media_url}
        className="mt-4 max-h-[42vh] w-full rounded-2xl bg-black object-contain"
      />
    );
  }
  return (
    <Media
      src={slide.media_url}
      alt={slide.heading || ""}
      className="mt-4 max-h-[42vh] w-full rounded-2xl object-cover"
    />
  );
}

/** The live record, as facts. Empty for a story; a destination for a sponsor. */
function SubjectFacts({ subject, theme }) {
  if (!subject || subject.kind === "sponsored" || !subject.facts?.length) return null;
  return (
    <dl className={`mt-5 grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl p-4 ${theme.panel}`}>
      {subject.facts.map((fact) => (
        <div key={fact.label}>
          <dt className={`text-micro font-bold uppercase tracking-[0.12em] ${theme.faint}`}>{fact.label}</dt>
          <dd className="mt-0.5 text-sm font-semibold leading-snug">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function CallToAction({ slide, theme, onTap }) {
  if (!slide.cta_url) return null;
  const label = slide.cta_label || "Open";
  const className = `mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold transition-colors ${theme.button}`;
  const content = (
    <>
      {label}
      <ArrowUpRight size={16} aria-hidden="true" />
    </>
  );
  return isExternal(slide.cta_url) ? (
    <a href={slide.cta_url} target="_blank" rel="noopener noreferrer" onClick={onTap} className={className}>
      {content}
    </a>
  ) : (
    <Link to={slide.cta_url} onClick={onTap} className={className}>
      {content}
    </Link>
  );
}
