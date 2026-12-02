import { Link } from "react-router-dom";
import {
  ArrowRight, CalendarDays, KeyRound, LayoutGrid, Package, Wrench,
} from "lucide-react";
import { resultsHref } from "@/config/searchCategories";
import { cn } from "@/lib/utils";
import { photoUrl } from "@/lib/photos";
import Media from "@/components/ui/Media";

/**
 * EXPLORE WASTA — the four front doors, not five competing grids.
 *
 * The review's homepage is deliberately short: search first, then the four
 * things a person can actually do. "All" is not a fifth door — it is the
 * "View all" link, because "everything" is a destination, not a category.
 *
 * Each card is one shape, one icon plate, one title and one plain-language
 * description. The category colour is the same one the results wear, so the
 * door and the room behind it agree.
 */
const DOORS = [
  {
    key: "all",
    title: "All categories",
    description: "Everything the network has, in one feed",
    icon: LayoutGrid,
    plate: "bg-cat-all-soft text-cat-all-text",
    photo: "commerce-goods",
    wide: true,
  },
  {
    key: "goods",
    title: "Goods",
    description: "Products, produce and supplies",
    icon: Package,
    plate: "bg-cat-goods-soft text-cat-goods-text",
    photo: "commerce-goods",
  },
  {
    key: "services",
    title: "Services",
    description: "Local professionals and trades",
    icon: Wrench,
    plate: "bg-cat-services-soft text-cat-services-text",
    photo: "work-technician",
  },
  {
    key: "rentals",
    title: "Rentals",
    description: "Tools, spaces and vehicles",
    icon: KeyRound,
    plate: "bg-cat-rentals-soft text-cat-rentals-text",
    photo: "rental-tools",
  },
  {
    key: "events",
    title: "Events",
    description: "Rounds and meetups nearby",
    icon: CalendarDays,
    plate: "bg-cat-events-soft text-cat-events-text",
    photo: "culture-conference",
  },
];

export default function DiscoveryBand() {
  return (
    <section aria-labelledby="discovery-heading" data-testid="discovery-band" className="space-y-3">
      <div className="ds-section-head">
        <div>
          <p className="ds-eyebrow">The marketplace</p>
          <h2 id="discovery-heading" className="mt-1">Explore Wasta</h2>
        </div>
        <Link to={resultsHref({ category: "all" })} className="ds-action">
          View all
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>

      <ul className="grid grid-cols-2 gap-3" data-testid="explore-categories">
        {DOORS.map(({ key, title, description, icon: Icon, plate, photo, wide }) => (
          <li key={key} className={cn("min-w-0", wide && "col-span-2")}>
            <Link
              to={resultsHref({ category: key })}
              data-testid={key === "all" ? "explore-kind-all" : `explore-kind-${key === "goods" ? "listing" : key === "services" ? "service" : key === "rentals" ? "rental" : "event"}`}
              data-category={key}
              className={cn("ds-category-card group p-0", wide && "sm:flex-row sm:items-center")}
            >
              {/* Every door wears the same picture box at the same ratio, so a
                  row of them reads as one set rather than five crops. */}
              <span
                className={cn(
                  "relative block w-full shrink-0 overflow-hidden bg-surface-3",
                  wide ? "aspect-[16/7] sm:aspect-auto sm:h-full sm:w-48" : "aspect-[16/9]",
                )}
              >
                <Media
                  src={photoUrl(photo)}
                  alt=""
                  className="h-full w-full object-cover transition-transform duration-3 group-hover:scale-[1.03]"
                  fallback={<span className={cn("block h-full w-full", plate)} aria-hidden="true" />}
                />
                <span className={cn("absolute left-2 top-2 grid h-8 w-8 place-items-center rounded-lg bg-surface-1/95 shadow-sm", plate)}>
                  <Icon size={15} aria-hidden="true" />
                </span>
              </span>
              <span className={cn("flex min-w-0 flex-1 flex-col p-3", wide && "sm:p-4")}>
                <span className="block text-sm font-extrabold leading-snug text-ink-1">
                  {title}
                </span>
                <span className="mt-0.5 block text-2xs leading-snug text-ink-3">
                  {description}
                </span>
                <span className="mt-auto inline-flex items-center gap-1 pt-2 text-2xs font-bold text-brand-700 dark:text-brand-300">
                  Browse
                  <ArrowRight
                    size={12}
                    aria-hidden="true"
                    className="transition-transform duration-2 group-hover:translate-x-0.5"
                  />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
