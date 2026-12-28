import { useEffect, useMemo, useState } from "react";
import { ArrowRight, PenLine, Search } from "lucide-react";
import { Link } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import MagazineCard from "@/components/magazine/MagazineCard";
import CoverStory from "@/components/magazine/CoverStory";
import DepartmentGrid from "@/components/magazine/DepartmentGrid";
import Media from "@/components/ui/Media";
import Input from "@/components/ui/Input";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, magazineAPI } from "@/lib/api";
import { MAGAZINE_FORMATS, parseMagazineDate } from "@/lib/magazine";

const publishedTime = (item) => parseMagazineDate(item.published_at)?.getTime() || 0;

/** The public cover of Wasta Magazine: a publication, not a dashboard. */
export default function MagazineHome() {
  const [items, setItems] = useState(null);
  const [comics, setComics] = useState([]);
  const [error, setError] = useState("");
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setItems(null);
    setComics([]);
    setError("");
    Promise.all([
      magazineAPI.feed({ limit: 48, q: query || undefined }),
      magazineAPI.comics(),
    ]).then(([feed, comicFeed]) => {
      if (!alive) return;
      setItems((feed.data.items || []).filter((item) => item.department && item.format));
      setComics(comicFeed.data.items || []);
    }).catch((err) => {
      if (alive) setError(apiError(err, "The magazine could not be opened right now."));
    });
    return () => { alive = false; };
  }, [query, reload]);

  // Magazine cards are standalone editorial stories, never attached or
  // sponsored Editions promotions.
  const editorial = useMemo(() => (items || []).filter((item) => item.category === "story"), [items]);
  // Comics and cartoons have their own visual shelf; they do not displace the
  // publication's editorial cover or masquerade as the main reading layout.
  const stories = useMemo(
    () => editorial.filter((item) => !["comic", "cartoon"].includes(item.format)),
    [editorial],
  );
  const featured = useMemo(
    () => stories.find((item) => item.featured) || stories[0] || null,
    [stories],
  );
  const editorPicks = useMemo(() => {
    const marked = stories.filter((item) => item.featured && item.slug !== featured?.slug);
    return (marked.length ? marked : stories.filter((item) => item.slug !== featured?.slug)).slice(0, 3);
  }, [stories, featured]);
  const editorPicksAreFeatured = editorPicks.length > 0 && editorPicks.every((item) => item.featured);
  const latest = useMemo(
    () => stories.filter((item) => item.slug !== featured?.slug)
      .sort((a, b) => publishedTime(b) - publishedTime(a)).slice(0, 8),
    [stories, featured],
  );
  const trending = useMemo(
    () => stories.filter((item) => (item.opens || 0) > 0)
      .sort((a, b) => (b.opens || 0) - (a.opens || 0) || publishedTime(b) - publishedTime(a)).slice(0, 4),
    [stories],
  );
  const creators = useMemo(() => {
    const seen = new Map();
    for (const item of editorial) {
      const handle = item.creator?.handle || item.publisher?.handle;
      if (handle && !seen.has(handle)) seen.set(handle, item.creator || item.publisher);
    }
    return [...seen.values()].slice(0, 6);
  }, [editorial]);

  const submitSearch = (event) => {
    event.preventDefault();
    setQuery(term.trim());
  };

  return (
    <div className="magazine-editorial min-h-screen pb-20" data-testid="magazine-home">
      <MagazineMasthead />
      <main className="mx-auto max-w-7xl px-4 sm:px-6">
        <section aria-label="Search Wasta Magazine" className="border-b border-magazine-forest/15 py-5">
          <form onSubmit={submitSearch} className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Input
              icon={Search}
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Search story titles, summaries and tags"
              aria-label="Search Wasta Magazine"
              wrapperClassName="sm:max-w-xl sm:flex-1"
            />
            <button type="submit" className="ds-cta min-h-11 !bg-magazine-forest self-start sm:self-auto">Search the magazine</button>
            {query && <button type="button" onClick={() => { setTerm(""); setQuery(""); }} className="min-h-11 text-2xs font-bold text-magazine-forest underline">Clear search</button>}
          </form>
        </section>

        {error && <div role="alert" className="mt-5 rounded-2xl bg-magazine-paper p-4 text-sm text-danger"><p>{error}</p><button type="button" onClick={() => setReload((value) => value + 1)} className="mt-2 min-h-11 font-bold text-magazine-forest underline">Try again</button></div>}
        {items === null && !error && <div className="py-16"><PageSpinner label="Opening the magazine…" /></div>}

        {items && (
          <>
            <section aria-labelledby="cover-story" className="border-b border-magazine-forest/15 py-7 sm:py-10">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">{featured?.featured ? "The cover story" : "From the latest issue"}</p>
                <span className="text-2xs text-magazine-ink/80">Wasta Magazine · {new Date().getFullYear()}</span>
              </div>
              {featured ? (
                <div id="cover-story" className="mt-4"><CoverStory item={featured} eyebrow={featured.featured ? "Editor’s cover" : "Latest publication"} railLabel={editorPicksAreFeatured ? "Editor’s picks" : "More from the issue"} rail={editorPicks.length > 0 ? <div>
                  <div className="flex items-end justify-between gap-3"><div><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">{editorPicksAreFeatured ? "Editor’s picks" : "More from the issue"}</p><h2 id="picks-heading" className="mt-1 font-display text-2xl font-semibold">Worth your time.</h2></div><Link to="/magazine/discover" className="inline-flex min-h-11 items-center gap-1 text-2xs font-bold text-magazine-forest">Discover <ArrowRight size={13} /></Link></div>
                  <div className="mt-4 space-y-2">{editorPicks.map((item) => <MagazineCard key={item.id || item.slug} item={item} variant="row" />)}</div>
                </div> : null} /></div>
              ) : (
                <div id="cover-story" className="mt-4 rounded-3xl border border-magazine-forest/20 bg-magazine-paper p-6 sm:p-8">
                  <h1 className="font-display text-3xl font-semibold">{editorial.length ? "The next written cover is waiting for a writer." : "The next cover is waiting for a writer."}</h1>
                  <p className="mt-3 max-w-xl text-sm leading-relaxed text-magazine-ink/80">{editorial.length ? "There are no published articles for the main cover yet. Published comics remain in their visual shelf below; nothing is invented to fill this space." : "There are no published magazine records yet. Nothing here is invented to fill the cover."}</p>
                  <div className="mt-5 flex flex-wrap gap-3"><Link to="/magazine/discover" className="ds-cta-secondary !border-magazine-forest/30 !text-magazine-forest">Explore the magazine</Link><Link to="/magazine/publish" className="ds-cta !bg-magazine-forest">Publish with Wasta Magazine</Link></div>
                </div>
              )}
            </section>

            <section aria-labelledby="departments-heading" className="border-b border-magazine-forest/15 py-7">
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Departments</p>
              <h2 id="departments-heading" className="mt-1 font-display text-2xl font-semibold sm:text-3xl">Find your way into the story.</h2>
              <DepartmentGrid items={editorial} />
            </section>

            <section aria-labelledby="trending-heading" className="border-t border-magazine-forest/15 py-7">
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Trending articles</p>
              <h2 id="trending-heading" className="mt-1 font-display text-2xl font-semibold">What readers are opening.</h2>
              {trending.length > 0 ? <div className="mt-3 grid gap-x-6 rounded-2xl bg-magazine-paper/70 px-3 sm:grid-cols-2">{trending.map((item) => <MagazineCard key={item.id || item.slug} item={item} variant="row" />)}</div> : <div className="mt-4 rounded-2xl border border-dashed border-magazine-forest/20 p-5"><p className="text-sm text-magazine-ink/80">No opening counts are available yet. Trending will appear when readers open published stories; nothing is inferred from saves or likes.</p><Link to="/magazine/discover" className="mt-2 inline-flex min-h-11 text-2xs font-bold text-magazine-forest underline">Explore the latest publications</Link></div>}
            </section>

            <section aria-labelledby="latest-heading" className="border-t border-magazine-forest/15 py-7">
              <div className="flex items-end justify-between gap-3"><div><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Latest publications</p><h2 id="latest-heading" className="mt-1 font-display text-2xl font-semibold sm:text-3xl">Fresh from the desks.</h2></div><Link to="/magazine/discover" className="inline-flex min-h-11 items-center gap-1 text-2xs font-bold text-magazine-forest">All publications <ArrowRight size={13} /></Link></div>
              {latest.length > 0 ? <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">{latest.map((item) => <MagazineCard key={item.id || item.slug} item={item} />)}</div> : <p className="mt-4 text-sm text-magazine-ink/80">No additional publications are out yet.</p>}
            </section>

            <section aria-labelledby="comics-heading" className="border-t border-magazine-forest/15 py-7">
              <div className="flex items-end justify-between gap-3"><div><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Wasta Comics</p><h2 id="comics-heading" className="mt-1 font-display text-2xl font-semibold">Series worth following.</h2></div><Link to="/magazine/department/comics" className="min-h-11 text-2xs font-bold text-magazine-forest">All comics</Link></div>
              {comics.length > 0 ? <div className="mt-3 flex gap-3 overflow-x-auto pb-2">{comics.map((series) => <Link key={series.id} to={`/magazine/comics/${series.id}`} className="flex w-40 shrink-0 flex-col items-stretch"><Media src={series.cover_url} alt="" className="aspect-[4/5] w-40 rounded-2xl object-cover" fallback={<div className="flex aspect-[4/5] w-40 flex-col justify-between rounded-2xl bg-magazine-gold p-3 text-magazine-ink"><span className="text-2xs font-bold">WASTA COMICS</span><span className="font-display text-lg font-semibold">{series.title}</span></div>} /><span className="mt-2 block truncate text-xs font-bold">{series.title}</span><span className="text-2xs text-magazine-ink/80">{series.episode_count} episode{series.episode_count === 1 ? "" : "s"} · {series.creator?.name}</span></Link>)}</div> : <p className="mt-3 text-sm text-magazine-ink/80">No comic series have been published yet. The first panel is waiting.</p>}
            </section>

            <section aria-labelledby="contributors-heading" className="border-t border-magazine-forest/15 py-7">
              <div className="flex items-end justify-between gap-3"><div><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Contributor spotlight</p><h2 id="contributors-heading" className="mt-1 font-display text-2xl font-semibold">The voices behind the pages.</h2></div><Link to="/magazine/writers" className="min-h-11 text-2xs font-bold text-magazine-forest">Meet the writers</Link></div>
              {creators.length > 0 ? <div className="mt-4 flex gap-3 overflow-x-auto pb-2">{creators.map((creator) => { const handle = creator.handle; return <Link key={handle} to={`/magazine/creators/${encodeURIComponent(handle)}`} className="flex w-56 shrink-0 items-center gap-3 rounded-2xl bg-magazine-paper/70 p-3"><Media src={creator.avatar_url || creator.logo_url} alt="" className="h-11 w-11 rounded-full object-cover" fallback={<span className="grid h-11 w-11 place-items-center rounded-full bg-magazine-forest font-display text-lg text-white">{(creator.name || "W")[0]}</span>} /><span className="min-w-0"><span className="block truncate text-xs font-bold">{creator.name || creator.business_name || handle}</span><span className="block truncate text-2xs text-magazine-ink/80">@{handle}</span></span></Link>; })}</div> : <p className="mt-3 text-sm text-magazine-ink/80">Contributor profiles appear as real publications are shared.</p>}
            </section>

            <section aria-labelledby="publish-heading" className="my-7 rounded-3xl bg-magazine-forest p-6 text-white sm:p-8">
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-gold">Your voice belongs here</p><h2 id="publish-heading" className="mt-2 font-display text-3xl font-semibold">Publish with Wasta Magazine</h2><p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/75">Free to read. Free to publish. Choose the form that fits your work, save a draft, preview it, and publish according to your permissions.</p><div className="mt-4 flex flex-wrap gap-2">{MAGAZINE_FORMATS.map((format) => <span key={format.key} className="rounded-full border border-white/25 px-3 py-1 text-2xs font-semibold">{format.label}</span>)}</div><Link to="/magazine/publish" className="ds-cta mt-5 min-h-11 !bg-magazine-gold !text-magazine-ink"><PenLine size={15} /> Start publishing</Link>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
