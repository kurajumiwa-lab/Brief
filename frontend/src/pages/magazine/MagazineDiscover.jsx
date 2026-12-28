import { useEffect, useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import MagazineCard from "@/components/magazine/MagazineCard";
import Input from "@/components/ui/Input";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, magazineAPI } from "@/lib/api";
import { MAGAZINE_DEPARTMENTS, MAGAZINE_FORMATS, parseMagazineDate } from "@/lib/magazine";

const publishedTime = (item) => parseMagazineDate(item.published_at)?.getTime() || 0;

/** Deep-linkable editorial discovery over the existing feed contract. */
export default function MagazineDiscover() {
  const [params, setParams] = useSearchParams();
  const query = params.get("q") || "";
  const department = params.get("department") || "";
  const format = params.get("format") || "";
  const offset = Math.max(0, Number(params.get("offset")) || 0);
  const [term, setTerm] = useState(query);
  const [items, setItems] = useState(null);
  const [shelfItems, setShelfItems] = useState(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [shelfError, setShelfError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => { setTerm(query); }, [query]);
  useEffect(() => {
    let alive = true;
    setError("");
    if (offset === 0) setItems(null);
    magazineAPI.feed({ q: query || undefined, department: department || undefined, format: format || undefined, offset, limit: 24 })
      .then(({ data }) => {
        if (!alive) return;
        setItems((current) => offset === 0 ? (data.items || []) : [...(current || []), ...(data.items || [])]);
        setTotal(data.total || 0);
      })
      .catch((err) => { if (alive) setError(apiError(err, "Discovery could not be loaded.")); });
    return () => { alive = false; };
  }, [query, department, format, offset, reload]);

  useEffect(() => {
    let alive = true;
    setShelfItems(null);
    setShelfError("");
    magazineAPI.feed({ limit: 48 })
      .then(({ data }) => { if (alive) setShelfItems(data.items || []); })
      .catch((err) => { if (alive) setShelfError(apiError(err, "The editorial shelves could not be loaded.")); });
    return () => { alive = false; };
  }, [reload]);

  const latestShelf = [...(shelfItems || [])].sort((a, b) => publishedTime(b) - publishedTime(a)).slice(0, 4);
  const trendingShelf = (shelfItems || []).filter((item) => (item.opens || 0) > 0)
    .sort((a, b) => (b.opens || 0) - (a.opens || 0) || publishedTime(b) - publishedTime(a)).slice(0, 4);

  const update = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== "offset") next.delete("offset");
    setParams(next);
  };
  const clear = () => setParams({});

  return (
    <div className="magazine-editorial min-h-screen pb-20" data-testid="magazine-discover">
      <MagazineMasthead compact />
      <main className="mx-auto max-w-7xl px-4 sm:px-6">
        <header className="py-7 sm:py-9">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Editorial discovery</p>
          <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight sm:text-5xl">Follow an idea.</h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-magazine-ink/80">Search the real magazine, choose a desk, or filter by the form of the story. Every result opens a published Wasta page.</p>
        </header>

        <section aria-label="Discovery filters" className="rounded-3xl border border-magazine-forest/15 bg-magazine-paper/70 p-4 sm:p-5">
          <form onSubmit={(event) => { event.preventDefault(); update("q", term.trim()); }} className="flex flex-col gap-3 sm:flex-row">
            <Input icon={Search} value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Search titles, summaries and tags" aria-label="Search the magazine" wrapperClassName="flex-1" />
            <button type="submit" className="ds-cta min-h-11 !bg-magazine-forest">Search</button>
            {(query || department || format) && <button type="button" onClick={clear} className="min-h-11 px-3 text-2xs font-bold text-magazine-forest underline">Clear filters</button>}
          </form>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block text-2xs font-bold text-magazine-ink/80">Department<select value={department} onChange={(event) => update("department", event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-magazine-forest/20 bg-magazine-paper p-3 text-sm font-normal"><option value="">All departments</option>{MAGAZINE_DEPARTMENTS.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}</select></label>
            <label className="block text-2xs font-bold text-magazine-ink/80">Format<select value={format} onChange={(event) => update("format", event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-magazine-forest/20 bg-magazine-paper p-3 text-sm font-normal"><option value="">All formats</option>{MAGAZINE_FORMATS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
          </div>
          <p className="mt-3 flex items-center gap-2 text-2xs text-magazine-ink/80"><SlidersHorizontal size={14} aria-hidden="true" /> Filters are saved in the link so you can share this view.</p>
        </section>

        <section aria-label="Editorial shelves" className="border-b border-magazine-forest/15 py-7">
          {shelfError && <div role="alert" className="rounded-2xl bg-magazine-paper p-4 text-sm text-danger"><p>{shelfError}</p><button type="button" onClick={() => setReload((value) => value + 1)} className="mt-2 min-h-11 font-bold text-magazine-forest underline">Try again</button></div>}
          {shelfItems === null && !shelfError && <PageSpinner label="Opening the editorial shelves…" />}
          {shelfItems && <div className="grid gap-8 lg:grid-cols-2">
            <section aria-labelledby="discover-trending-heading">
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Trending in this issue</p>
              <h2 id="discover-trending-heading" className="mt-1 font-display text-2xl font-semibold">What readers are opening.</h2>
              {trendingShelf.length > 0 ? <div className="mt-4 grid grid-cols-2 gap-3">{trendingShelf.map((item) => <div key={item.id || item.slug}><MagazineCard item={item} /><p className="mt-1 text-2xs font-bold text-magazine-forest">{item.opens} open{item.opens === 1 ? "" : "s"}</p></div>)}</div> : <div className="mt-4 rounded-2xl border border-dashed border-magazine-forest/20 p-4"><p className="text-sm text-magazine-ink/80">No opening counts are available yet. Saves and likes do not create a trending rank.</p><Link to="/magazine/department/stories" className="mt-2 inline-flex min-h-11 text-2xs font-bold text-magazine-forest underline">Browse the Stories Desk</Link></div>}
            </section>
            <section aria-labelledby="discover-latest-heading" id="latest-shelf">
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Latest in this issue</p>
              <h2 id="discover-latest-heading" className="mt-1 font-display text-2xl font-semibold">Fresh from the desks.</h2>
              {latestShelf.length > 0 ? <div className="mt-4 grid grid-cols-2 gap-3">{latestShelf.map((item) => <MagazineCard key={item.id || item.slug} item={item} />)}</div> : <div className="mt-4 rounded-2xl border border-dashed border-magazine-forest/20 p-4"><p className="text-sm text-magazine-ink/80">No published magazine records are available yet.</p><Link to="/magazine/publish" className="mt-2 inline-flex min-h-11 text-2xs font-bold text-magazine-forest underline">Publish the first story</Link></div>}
            </section>
          </div>}
        </section>

        {error && <div role="alert" className="mt-5 rounded-2xl bg-magazine-paper p-4 text-sm text-danger"><p>{error}</p><button type="button" onClick={() => setReload((value) => value + 1)} className="mt-2 min-h-11 font-bold text-magazine-forest underline">Try again</button></div>}
        {items === null && !error && <div className="py-16"><PageSpinner label="Opening the editorial desk…" /></div>}
        {items && !error && <section aria-labelledby="results-heading" className="py-6">
          <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">The magazine index</p><h2 id="results-heading" className="mt-1 font-display text-2xl font-semibold">{total} publication{total === 1 ? "" : "s"} found</h2></div>{items.length > 0 && <p className="text-2xs text-magazine-ink/80">Showing {items.length} of {total}</p>}</div>
          {items.length > 0 ? <><div className="mt-5 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">{items.map((item) => <MagazineCard key={item.id || item.slug} item={item} />)}</div>{items.length < total && <button type="button" onClick={() => update("offset", String(offset + 24))} className="ds-cta-secondary mx-auto mt-6 flex min-h-11 !border-magazine-forest/30 !text-magazine-forest">Load more</button>}</> : <div className="mt-5 rounded-3xl border border-dashed border-magazine-forest/25 bg-magazine-paper/60 p-6 text-center"><h3 className="font-display text-2xl">No published stories match this view.</h3><p className="mx-auto mt-2 max-w-md text-sm text-magazine-ink/80">Try a broader search or another department. Nothing has been substituted for the missing result.</p><div className="mt-4 flex flex-wrap justify-center gap-3"><button type="button" onClick={clear} className="ds-cta-secondary !border-magazine-forest/30 !text-magazine-forest">Clear filters</button><Link to="/magazine/publish" className="ds-cta !bg-magazine-forest">Write for the magazine</Link></div></div>}
        </section>}
      </main>
    </div>
  );
}
