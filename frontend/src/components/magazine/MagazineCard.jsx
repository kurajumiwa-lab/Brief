import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import Media from "@/components/ui/Media";
import {
  DEPARTMENT_BY_KEY,
  departmentLabel,
  formatLabel,
  isSatire,
  magazineDate,
  magazineHref,
  readingMinutes,
} from "@/lib/magazine";
import { PUBLICATION_BY_KEY } from "@/lib/editions";

/** One publication, presented according to its actual editorial format. */
export default function MagazineCard({ item, variant = "standard" }) {
  const legacyEdition = !item.department && !item.reading_url && item.category && item.category !== "story";
  const department = DEPARTMENT_BY_KEY[item.department] || (legacyEdition
    ? { shortName: "Editions", className: "bg-surface-2 text-ink-1" }
    : DEPARTMENT_BY_KEY.stories);
  const featured = variant === "feature";
  const row = variant === "row";
  // Legacy Editions promotions keep their original reader. Magazine records
  // use the editorial reader; an attached event/seller promotion must not be
  // sent to a magazine URL that does not belong to it.
  const href = item.reading_url || (item.department ? magazineHref(item.slug) : `/editions/${encodeURIComponent(item.slug)}`);
  const creator = item.creator || item.publisher || {};
  const label = isSatire(item)
    ? "Satire · parody"
    : legacyEdition
      ? item.category_label || "Edition"
      : item.format === "opinion"
        ? "Opinion"
        : item.format && item.format !== "article"
          ? formatLabel(item.format)
          : item.category_label || "Story";

  return (
    <article
      className={row ? "flex gap-3 border-b border-edge-1 py-3 last:border-0" : "min-w-0"}
      data-testid={variant === "feature" ? "story-lead" : variant === "row" ? "story-row" : "magazine-card"}
      data-format={item.format || "article"}
    >
      <Link to={href} aria-label={`Read ${item.title}`} className={`ds-focus group block shrink-0 overflow-hidden ${row ? "w-24" : featured ? "w-full" : "w-full"}`}>
        <Media
          src={item.cover_url}
          alt=""
          className={`${row ? "aspect-square w-24" : featured ? "aspect-[16/10] w-full" : "aspect-[4/3] w-full"} rounded-2xl object-cover`}
          fallback={
            <div className={`relative flex ${row ? "aspect-square w-24" : featured ? "aspect-[16/10] w-full" : "aspect-[4/3] w-full"} flex-col justify-between overflow-hidden rounded-2xl p-3 ${department.className}`}>
              <span className="wasta-weave pointer-events-none absolute inset-0 opacity-40" aria-hidden="true" />
              <span className="relative text-[0.62rem] font-bold uppercase tracking-[0.14em]">
                {department.shortName}
              </span>
              <span className="relative font-display text-lg font-semibold leading-tight line-clamp-3">
                {row ? department.shortName : item.title}
              </span>
            </div>
          }
        />
      </Link>
      <div className={`min-w-0 ${row ? "flex-1 py-0.5" : "mt-3"}`}>
        <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] font-bold uppercase tracking-[0.12em] text-ink-4">
          <span className={isSatire(item) ? "text-magazine-terracotta-ink" : "text-brand-700 dark:text-brand-300"}>
            {label}
          </span>
          {item.category === "sponsored" ? (
            <span data-testid="story-sponsored" className="normal-case tracking-normal">Sponsored · Paid partnership</span>
          ) : legacyEdition ? (
            <span className="normal-case tracking-normal">{item.category_label || "Network"} · Wasta Editions</span>
          ) : (
            <span className="normal-case tracking-normal">Editorial · Independent voice</span>
          )}
          {item.format === "comic" && item.episode_number && <span>· Episode {item.episode_number}</span>}
        </div>
        <h3 className={`${row ? "text-sm" : featured ? "font-display text-2xl sm:text-3xl" : "font-display text-lg"} mt-1 font-semibold leading-tight`}>
          <Link to={href} data-testid={featured ? "story-lead-link" : undefined} className="ds-focus hover:underline">{item.title}</Link>
        </h3>
        {!row && item.summary && <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-ink-3">{item.summary}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-ink-4">
          <span className="truncate">{`By ${creator.name || creator.handle || "Wasta contributor"}`}</span>
          {item.published_at && <span>{`· ${magazineDate(item.published_at)}`}</span>}
          <span>{`· ${readingMinutes(item)} min read`}</span>
          {PUBLICATION_BY_KEY[item.section]?.name && <span>{`· ${PUBLICATION_BY_KEY[item.section].name}`}</span>}
          {(item.slide_count || item.slides?.length) > 0 && <span>{`· ${item.slide_count || item.slides.length} slides`}</span>}
          {!row && <Link to={href} className="ml-auto inline-flex items-center gap-1 font-bold text-brand-700 dark:text-brand-300">
            Read <ArrowUpRight size={12} aria-hidden="true" />
          </Link>}
        </div>
        {item.subject?.url && (
          item.subject.url.startsWith("/") ? (
            <Link to={item.subject.url} data-testid="story-subject" className="mt-1 inline-block text-2xs font-bold text-brand-700 hover:underline">{item.subject.title}</Link>
          ) : (
            <a href={item.subject.url} target="_blank" rel="noreferrer" data-testid="story-subject" className="mt-1 inline-block text-2xs font-bold text-brand-700 hover:underline">{item.subject.title}</a>
          )
        )}
        {row && <span className="mt-1 block text-2xs text-ink-4">{legacyEdition ? "Wasta Editions" : departmentLabel(item.department)}</span>}
      </div>
    </article>
  );
}
