import Media from "@/components/ui/Media";
import { categoryLabel, themeFor } from "@/lib/editions";

/**
 * THE COVER — the card, and the first slide.
 *
 * An edition with a photograph shows it. An edition without one is not a grey
 * box: the plate carries the category and the title in the display face on
 * the tone the publisher chose, over the quiet woven field. That is what lets
 * someone with no photographs publish something that still looks deliberate.
 *
 * The same component draws the cover in the feed, on Home and in the viewer,
 * so an edition cannot look like one thing in a list and another when opened.
 */
export default function EditionCover({
  title,
  coverUrl,
  tone = "forest",
  category,
  className = "",
  compact = false,
}) {
  const theme = themeFor(tone);
  return (
    <div className={`relative overflow-hidden ${theme.stage} ${className}`}>
      <Media
        src={coverUrl}
        alt=""
        className="h-full w-full object-cover"
        fallback={
          <div aria-hidden="true" className="relative flex h-full w-full flex-col justify-between">
            <span className="wasta-weave absolute inset-0" />
            <span className={`relative font-bold uppercase tracking-[0.14em] ${compact ? "p-3 text-micro" : "p-4 text-micro"} ${theme.muted}`}>
              {categoryLabel(category)}
            </span>
            <span className={`relative font-display font-semibold leading-tight ${compact ? "p-3 text-base" : "p-4 text-xl"} line-clamp-3`}>
              {title}
            </span>
          </div>
        }
      />
    </div>
  );
}
