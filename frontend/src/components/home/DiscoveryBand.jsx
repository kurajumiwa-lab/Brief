import { Link } from "react-router-dom";
import {
  ArrowRight, CalendarDays, KeyRound, LayoutGrid, Package, Wrench,
} from "lucide-react";
import { resultsHref } from "@/config/searchCategories";
import { cn } from "@/lib/utils";
import { photoUrl } from "@/lib/photos";
import Media from "@/components/ui/Media";
import ShelfHeader from "@/components/home/ShelfHeader";

/**
 * SHELF 02 + 03 — ONE CATEGORY NAVIGATION, NOT TWO.
 *
 * The review counted the categories appearing "in multiple places": the hero
 * chips, this grid, and the shelf headings further down. There is now ONE
 * primary category navigation on Home, and it is this shelf. The hero's chips
 * are gone, because a chip row above a grid of the same four words is the same
 * menu twice.
 *
 * The five doors, in the review's terms:
 *
 *   1. GOODS      products and supplies
 *   2. SERVICES   skills and professionals
 *   3. RENTALS    tools and spaces
 *   4. EVENTS     meetups and gatherings
 *   5. ALL        everything, as one deliberate door rather than a "see all"
 *                 link that looks like it belongs to the heading
 *
 * Every tile is the same shape: one 5:3 photograph, one title, one short
 * description. "All" is the wide tile on top, because it is a real destination
 * and painting it as a text link made the grid look like four categories plus
 * an apology.
 */
const DOORS = [
  {
    key: "all",
    title: "All categories",
    description: "The whole marketplace, in one feed",
    icon: LayoutGrid,
    plate: "bg-cat-all-soft text-cat-all-text",
    photo: "banner-produce",
    wide: true,
  },
  {
    key: "goods",
    title: "Goods",
    description: "Products and supplies",
    icon: Package,
    plate: "bg-cat-goods-soft text-cat-goods-text",
    photo: "commerce-goods",
  },
  {
    key: "services",
    title: "Services",
    description: "Skills and professionals",
    icon: Wrench,
    plate: "bg-cat-services-soft text-cat-services-text",
    photo: "work-technician",
  },
  {
    key: "rentals",
    title: "Rentals",
    description: "Tools and spaces",
    icon: KeyRound,
    plate: "bg-cat-rentals-soft text-cat-rentals-text",
    photo: "rental-tools",
  },
  {
    key: "events",
    title: "Events",
    description: "Meetups and gatherings",
    icon: CalendarDays,
    plate: "bg-cat-events-soft text-cat-events-text",
    photo: "culture-conference",
  },
];

export default function DiscoveryBand() {
  return (
    <section aria-labelledby="discovery-heading" data-testid="discovery-band" className="space-y-3">
      <ShelfHeader
        id="discovery-heading"
        eyebrow="Shelf 03 · Categories"
        title="Shop by category"
        sentence="Four doors into the marketplace."
        to={resultsHref({ category: "all" })}
        linkLabel="See all"
      />

      <ul className="grid grid-cols-2 gap-3" data-testid="explore-categories">
        {DOORS.map(({ key, title, description, icon: Icon, plate, photo, wide }) => (
          <li key={key} className={cn("min-w-0", wide && "col-span-2")}>
            <Link
              to={resultsHref({ category: key })}
              data-testid={key === "all" ? "explore-kind-all" : `explore-kind-${key === "goods" ? "listing" : key === "services" ? "service" : key === "rentals" ? "rental" : "event"}`}
              data-category={key}
              className={cn(
                "ds-focus group flex h-full flex-col overflow-hidden rounded-2xl border border-edge-1 bg-surface-1 text-left transition-[border-color,box-shadow] duration-2 hover:border-edge-2 hover:shadow-sm",
                wide && "sm:flex-row",
              )}
            >
              {/* One ratio for the four doors (5:3, the review's category
                  ratio); the wide "Everything" door matches it in landscape. */}
              <span
                className={cn(
                  "relative block w-full shrink-0 overflow-hidden bg-surface-3",
                  wide ? "aspect-[16/9] sm:aspect-auto sm:h-auto sm:w-44" : "aspect-[5/3]",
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
              <span className="flex min-w-0 flex-1 flex-col p-3">
                <span className="block text-sm font-extrabold leading-snug text-ink-1">
                  {title}
                </span>
                <span className="mt-0.5 block text-2xs leading-snug text-ink-3">
                  {description}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <Link
        to={resultsHref({ category: "all" })}
        className="inline-flex items-center gap-1 text-xs font-bold text-brand-700 hover:text-brand-800 dark:text-brand-300"
      >
        Browse everything
        <ArrowRight size={13} aria-hidden="true" />
      </Link>
    </section>
  );
}
