import { Link } from "react-router-dom";
import { currency } from "@/lib/formatters";
import { cn } from "@/lib/utils";

/**
 * BUYERS ALSO SOURCED — the shared buyer set, honestly counted
 * (docs/market-read-sharkninja.md: their product pages say "buyers also
 * compared"; ours says what actually happened).
 *
 * Every row is a line that reached the shelf of a business which also sourced
 * this one — counted from received movements, the model's own definition of
 * a completed source. Not from views, not from clicks, not from guesses.
 *
 * Purely presentational. The page fetches; when nobody shared, this renders
 * nothing at all — the network never invents company for a lonely line.
 */
export default function AlsoSourced({ items, className = "" }) {
  const rows = (items || []).filter((row) => row?.item?.id && Number(row?.shared_buyers) > 0);
  if (!rows.length) return null;

  return (
    <section
      data-testid="also-sourced"
      aria-labelledby="also-sourced-heading"
      className={cn(className)}
    >
      <h2 id="also-sourced-heading" className="text-lg font-bold text-ink-1">
        Buyers also sourced
      </h2>
      <p className="mt-1 text-2xs text-ink-3">
        Counted from lines that actually reached a buyer's shelf — never from clicks or views.
      </p>
      <ul className="mt-3 flex gap-3 overflow-x-auto pb-1">
        {rows.map(({ item, shared_buyers }) => {
          const price = item.wholesale_price ?? item.unit_price;
          const shared = Number(shared_buyers);
          return (
            <li key={item.id} className="w-36 shrink-0">
              <Link
                to={`/listing/${item.id}`}
                data-testid="also-sourced-option"
                className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <div className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-surface-2">
                  {item.images?.[0] ? (
                    <img
                      src={item.images[0]}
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
                <p className="mt-1.5 truncate text-xs font-semibold text-ink-1">{item.name}</p>
                <p className="text-2xs font-bold tabular-nums text-ink-2">
                  {price != null ? currency(price) : "not stated"}
                </p>
                <p className="text-2xs font-semibold text-brand-700 dark:text-brand-300">
                  {shared} shared buyer{shared === 1 ? "" : "s"}
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
