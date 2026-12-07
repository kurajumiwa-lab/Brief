import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import ListingCard from "@/components/soko/ListingCard";
import SokoNav from "@/components/soko/SokoNav";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { PageSpinner } from "@/components/ui/Spinner";
import { COUNTRIES, ENGINES } from "@/config/soko";
import { failureReason } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";
import { useAuthStore } from "@/stores/authStore";
import { useOutsideStore } from "@/stores/outsideStore";

const PAGE = 24;

/**
 * SOKO — the open list.
 *
 * Public on purpose: a link in a WhatsApp thread has to open for the person
 * who receives it, and the first thing they may want is to look at what else
 * is there. Everything a person can do to a listing is behind sign-in, and the
 * server enforces that whatever this page shows.
 *
 * One list, narrowed. Choosing an engine, a country or a word changes which
 * rows come back and nothing else — there is no second screen to be lost in.
 */
export default function SokoPage() {
  const [params, setParams] = useSearchParams();
  const engine = params.get("engine") || "";
  const [word, setWord] = useState(params.get("q") || "");
  const [query, setQuery] = useState(params.get("q") || "");
  const [country, setCountry] = useState(params.get("country") || "");
  const [items, setItems] = useState(null);
  const [nextOffset, setNextOffset] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const token = useAuthStore((s) => s.token);
  const location = useOutsideStore((s) => s.location);
  const hasPoint = Boolean(location?.lat && location?.lng && location?.source !== "unset");

  const load = useCallback(
    async (offset) => {
      setLoading(true);
      setError("");
      try {
        const { data } = await sokoAPI.browse({
          engine: engine || undefined,
          q: query || undefined,
          country: country || undefined,
          lat: hasPoint ? location.lat : undefined,
          lng: hasPoint ? location.lng : undefined,
          limit: PAGE,
          offset,
        });
        setItems((previous) => (offset ? [...(previous || []), ...data.items] : data.items));
        setNextOffset(data.next_offset);
      } catch (err) {
        setError(failureReason(err, "Soko could not be loaded."));
      } finally {
        setLoading(false);
      }
    },
    [engine, query, country, hasPoint, location?.lat, location?.lng]
  );

  useEffect(() => {
    setItems(null);
    load(0);
  }, [load]);

  const chooseEngine = (value) => {
    const next = new URLSearchParams(params);
    if (value) next.set("engine", value);
    else next.delete("engine");
    setParams(next, { replace: true });
  };

  const search = (event) => {
    event.preventDefault();
    setQuery(word.trim());
    const next = new URLSearchParams(params);
    if (word.trim()) next.set("q", word.trim());
    else next.delete("q");
    setParams(next, { replace: true });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 pb-16">
      <header className="space-y-2">
        <p className="ds-eyebrow">Soko</p>
        <h1 className="ds-display">The commercial network</h1>
        <p className="ds-lede max-w-2xl">
          Clearance stock, adverts and artist rate cards in one list. A price is stated in the currency of its
          country and is never converted; nothing here moves money.
        </p>
        <SokoNav active="browse" member={Boolean(token)} />
        {!token && (
          <p className="ds-meta">
            <Link to="/auth" className="underline">Sign in</Link> to list something, ask a question or share a listing.
          </p>
        )}
      </header>

      <section aria-label="Narrow the list" className="space-y-3">
        <div role="group" aria-label="Engine" className="flex flex-wrap gap-1.5">
          {[{ value: "", label: "Everything" }, ...ENGINES].map((option) => (
            <button
              key={option.value || "all"}
              type="button"
              aria-pressed={engine === option.value}
              onClick={() => chooseEngine(option.value)}
              className={`ds-focus min-h-11 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                engine === option.value
                  ? "border-brand-600 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                  : "border-edge-2 bg-surface-1 text-ink-2 hover:bg-surface-2"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <form onSubmit={search} className="flex items-end gap-2">
          <Input
            wrapperClassName="min-w-0 flex-1"
            label="Search"
            value={word}
            maxLength={120}
            placeholder="What are you looking for?"
            onChange={(e) => setWord(e.target.value)}
          />
          <Button type="submit" variant="secondary" icon={Search}>Find</Button>
        </form>
        <div className="flex flex-wrap items-end gap-3">
          <Select
            label="Country"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="Every country"
            options={COUNTRIES.map((c) => ({ value: c.code, label: c.name }))}
          />
          {hasPoint && (
            <p className="ds-meta pb-2">Nearest first, around {location.label || "where you are looking"}.</p>
          )}
        </div>
      </section>

      {error && (
        <div role="alert" className="ds-panel space-y-2 p-4">
          <p className="text-sm text-ink-1">{error}</p>
          <Button size="sm" variant="secondary" onClick={() => load(0)}>Try again</Button>
        </div>
      )}
      {!items && !error && <PageSpinner label="Loading Soko…" />}

      {items && items.length === 0 && !error && (
        <EmptyState
          title="Nothing here yet"
          description={
            engine || query || country
              ? "No listing matches that. Widen the search, or be the first to list something."
              : "Nobody has listed anything yet. The first listing is yours."
          }
          action={
            <Button as={Link} to="/soko/new" icon={Plus}>List something</Button>
          }
        />
      )}

      {items && items.length > 0 && (
        <>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((listing) => (
              <li key={listing.id}>
                <ListingCard listing={listing} />
              </li>
            ))}
          </ul>
          {nextOffset !== null && (
            <div className="flex justify-center">
              <Button variant="secondary" loading={loading} onClick={() => load(nextOffset)}>
                Show more
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
