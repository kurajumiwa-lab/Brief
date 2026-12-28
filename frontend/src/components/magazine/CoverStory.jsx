import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import Media from "@/components/ui/Media";
import {
  DEPARTMENT_BY_KEY,
  departmentLabel,
  formatLabel,
  magazineDate,
  magazineHref,
  readingMinutes,
} from "@/lib/magazine";

/** The large, asymmetric cover composition used by the magazine homepage. */
export default function CoverStory({ item, eyebrow = "Cover story", rail = null, railLabel = "Editor’s picks" }) {
  const creator = item.creator || item.publisher || {};
  const href = magazineHref(item.slug);
  const department = DEPARTMENT_BY_KEY[item.department];
  return (
    <article className={`magazine-cover-grid ${rail ? "has-rail" : ""}`} data-testid="story-lead" data-format={item.format || "article"}>
      <Link to={href} className="magazine-cover-image ds-focus group block overflow-hidden rounded-3xl" aria-label={`Read ${item.title}`}>
        <Media
          src={item.cover_url}
          alt={item.cover_url ? item.title : ""}
          className="aspect-[16/10] w-full object-cover transition-transform duration-200 group-hover:scale-[1.01] sm:aspect-[4/3]"
          fallback={<div className={`relative flex aspect-[16/10] w-full flex-col justify-between overflow-hidden rounded-3xl p-5 sm:aspect-[4/3] sm:p-7 ${department?.className || "bg-magazine-forest text-white"}`}>
            <span className="wasta-weave pointer-events-none absolute inset-0 opacity-30" aria-hidden="true" />
            <span className="relative text-2xs font-bold uppercase tracking-[0.18em]">{departmentLabel(item.department)}</span>
            <span className="relative max-w-xl font-display text-3xl font-semibold leading-tight sm:text-4xl">{item.title}</span>
          </div>}
        />
      </Link>
      <div className={`magazine-cover-copy flex min-w-0 flex-col justify-center border-t border-magazine-forest/15 pt-5 ${rail ? "" : "md:border-l md:border-t-0 md:pl-6 md:pt-0"}`}>
        <div className="flex flex-wrap items-center gap-2 text-[0.68rem] font-bold uppercase tracking-[0.16em] text-magazine-earth-ink">
          <span>{eyebrow}</span><span aria-hidden="true">·</span><span>{formatLabel(item.format)}</span>
        </div>
        <h1 className="mt-3 font-display text-3xl font-semibold leading-[1.08] tracking-tight text-magazine-ink sm:text-4xl">
          <Link to={href} data-testid="story-lead-link" className="ds-focus hover:underline">{item.title}</Link>
        </h1>
        {item.summary && <p className="mt-4 text-sm leading-7 text-magazine-ink/80">{item.summary}</p>}
        <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 text-2xs text-magazine-ink/80">
          {creator.handle ? <Link to={`/magazine/creators/${encodeURIComponent(creator.handle)}`} className="font-bold text-magazine-forest">By {creator.name || creator.handle}</Link> : <span>By Wasta contributor</span>}
          {item.published_at && <span>{magazineDate(item.published_at)}</span>}
          <span>{readingMinutes(item)} min read</span>
        </div>
        <Link to={href} className="mt-5 inline-flex min-h-11 items-center gap-2 self-start rounded-full bg-magazine-forest px-5 text-xs font-bold text-white transition-colors hover:bg-magazine-dark">
          Read the story <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
      {rail && <aside className="magazine-cover-rail min-w-0 border-t border-magazine-forest/15 pt-5" aria-label={railLabel}>{rail}</aside>}
    </article>
  );
}
