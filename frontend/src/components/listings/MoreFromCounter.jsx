import { Link } from "react-router-dom";
import { currency } from "@/lib/formatters";
import { cn } from "@/lib/utils";

/**
 * MORE FROM THIS COUNTER — the honest swatch row
 * (docs/market-read-sharkninja.md: their product pages carry colour
 * swatches, where every colour is its own SKU. Ours already works that way:
 * every option IS its own listing. This row simply lets a buyer move between
 * a counter's lines of the same kind, instead of inventing a variant matrix
 * the data does not have).
 *
 * Purely presentational. The page fetches the seller's own in-stock lines in
 * the same category and hands them over; when there is nothing to show, this
 * renders nothing at all — no empty shelves.
 */
export default function MoreFromCounter({ items, category, shopName, className = "" }) {
  const options = (items || []).filter((item) => item && item.id);
  if (!options.length) return null;

  return (
    <section
      data-testid="more-from-counter"
      aria-labelledby="more-from-counter-heading"
      className={cn(className)}
    >
      <h2 id="more-from-counter-heading" className="text-lg font-bold text-ink-1">
        More from this counter
      </h2>
      <p className="mt-1 text-2xs text-ink-3">
        {category ? `Other ${category} lines` : "Other lines"}
        {shopName ? ` from ${shopName}` : " from this shop"} — each option is its own listing.
      </p>
      <ul className="mt-3 flex gap-3 overflow-x-auto pb-1">
        {options.map((option) => {
          const price = option.wholesale_price ?? option.unit_price;
          return (
            <li key={option.id} className="w-36 shrink-0">
              <Link
                to={`/listing/${option.id}`}
                data-testid="counter-option"
                className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <div className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-surface-2">
                  {option.images?.[0] ? (
                    <img
                      src={option.images[0]}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <span className="flex h-full items-center justify-center text-micro font-semibold text-ink-4">
                      No photo
                    </span>
                  )}
                </div>
                <p className="mt-1.5 truncate text-xs font-semibold text-ink-1">{option.name}</p>
                <p className="text-2xs font-bold tabular-nums text-ink-2">
                  {price != null ? currency(price) : "not stated"}
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
