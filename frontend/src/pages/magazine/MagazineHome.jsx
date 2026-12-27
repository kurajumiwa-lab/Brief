import { useEffect, useMemo, useState } from "react";
import { ArrowRight, PenLine, Search } from "lucide-react";
import { Link } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import MagazineCard from "@/components/magazine/MagazineCard";
import Media from "@/components/ui/Media";
import Input from "@/components/ui/Input";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, magazineAPI } from "@/lib/api";
import { MAGAZINE_DEPARTMENTS, MAGAZINE_FORMATS } from "@/lib/magazine";

/** The public cover of Wasta Magazine: a publication, not a dashboard. */
export default function MagazineHome() {
  const [items, setItems] = useState(null);
  const [comics, setComics] = useState([]);
  const [error, setError] = useState("");
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");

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
      setItems(feed.data.items || []);
      setComics(comicFeed.data.items || []);
    }).catch((err) => {
      if (alive) setError(apiError(err, "The magazine could not be opened right now."));
    });
    return () => { alive = false; };
  }, [query]);

  const featured = useMemo(() => {
    const editorial = (items || []).filter((item) => item.category !== "sponsored");
    return editorial.find((item) => item.featured) || editorial[0] || null;
  }, [items]);
  const latest = useMemo(
    () => (items || []).filter((item) => item.slug !== featured?.slug).slice(0, 8),
    [items, featured],
  );
  const trending = useMemo(
    () => [...(items || [])].sort((a, b) => (b.opens || 0) - (a.opens || 0)).slice(0, 4),
    [items],
  );
  const creators = useMemo(() => {
    const seen = new Map();
    for (const item of items || []) {
      const handle = item.creator?.handle || item.publisher?.handle;
      if (handle && !seen.has(handle)) seen.set(handle, item.creator || item.publisher);
    }
    return [...seen.values()].slice(0, 6);
  }, [items]);

  const submitSearch = (event) => {
    event.preventDefault();
    setQuery(term.trim());
  };

  return (
    <div className="min-h-screen bg-magazine-cream pb-20 text-magazine-charcoal" data-testid="magazine-home">
      <MagazineMasthead />
      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <section aria-label="Search Wasta Magazine" className="border-b border-magazine-forest/15 py-5">
          <form onSubmit={submitSearch} className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Input
              icon={Search}
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Search stories, comics, cartoonists and ideas"
              aria-label="Search Wasta Magazine"
              wrapperClassName="sm:max-w-xl sm:flex-1"
            />
            <button type="submit" className="ds-cta !bg-magazine-forest self-start sm:self-auto">Search the magazine</button>
          </form>
        </section>

        {error && <p role="alert" className="mt-5 rounded-xl bg-white p-4 text-sm text-danger">{error}</p>}
        {items === null && !error && <div className="py-16"><PageSpinner label="Opening the magazine…" /></div>}

        {items && (
          <>
            <section aria-labelledby="cover-story" className="py-7 sm:py-9">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-magazine-terracotta">The cover story</p>
                <span className="text-2xs text-magazine-charcoal/60">Wasta Magazine · {new Date().getFullYear()}</span>
              </div>
              {featured ? (
                <div id="cover-story" className="mt-4 grid gap-6 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
                  <MagazineCard item={featured} variant="feature" />
                  <div className="flex flex-col justify-center border-t border-magazine-forest/15 pt-5 md:border-l md:border-t-0 md:pl-6 md:pt-0">
                    <p className="text-[0.62rem] font-bold uppercase tracking-[0.18em] text-magazine-forest">In this issue</p>
                    <h2 className="mt-2 font-display text-2xl font-semibold leading-tight">A wide view of the African network.</h2>
                    <p className="mt-3 text-sm leading-relaxed text-magazine-charcoal/70">
                      Reporting, opinion, satire and original illustrations from the people and businesses that make Wasta.
                    </p>
                    <div className="mt-5 grid grid-cols-2 gap-2">
                      {MAGAZINE_DEPARTMENTS.slice(0, 4).map((department) => (
                        <Link key={department.key} to={`/magazine/department/${department.key}`} className={`rounded-xl p-3 text-2xs font-bold ${department.className}`}>
                          {department.shortName}
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded-3xl border border-magazine-forest/20 bg-white/60 p-6">
                  <h2 className="font-display text-2xl font-semibold">The first cover is yours to write.</h2>
                  <p className="mt-2 text-sm text-magazine-charcoal/70">There are no published magazine records yet. Nothing here is invented to fill the cover.</p>
                  <Link to="/magazine/publish" className="ds-cta mt-4 !bg-magazine-forest">Publish with Wasta Magazine</Link>
                </div>
              )}
            </section>

            <section aria-labelledby="departments-heading" className="border-y border-magazine-forest/15 py-7">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-magazine-terracotta">Departments</p>
                  <h2 id="departments-heading" className="mt-1 font-display text-2xl font-semibold">Six ways into the story.</h2>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {MAGAZINE_DEPARTMENTS.map((department) => {
                  const count = items.filter((item) => item.department === department.key).length;
                  return (
                    <Link key={department.key} to={`/magazine/department/${department.key}`} className={`flex min-h-32 flex-col justify-between rounded-2xl p-3 ${department.className}`}>
                      <span className="font-display text-lg font-semibold leading-tight">{department.shortName}</span>
                      <span className="text-[0.62rem] leading-snug opacity-80">
                        {count > 0 ? `${count} in this issue` : department.tagline}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>

            <section aria-labelledby="latest-heading" className="py-7">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-magazine-terracotta">Latest publications</p>
                  <h2 id="latest-heading" className="mt-1 font-display text-2xl font-semibold">Fresh from the desks.</h2>
                </div>
                <Link to="/magazine/department/stories" className="inline-flex items-center gap-1 text-2xs font-bold text-magazine-forest">All stories <ArrowRight size={13} /></Link>
              </div>
              {latest.length > 0 ? (
                <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
                  {latest.map((item) => <MagazineCard key={item.id || item.slug} item={item} />)}
                </div>
              ) : <p className="mt-4 text-sm text-magazine-charcoal/70">No additional publications are out yet.</p>}
            </section>

            <div className="grid gap-7 border-t border-magazine-forest/15 py-7 lg:grid-cols-2">
              <section aria-labelledby="trending-heading">
                <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-magazine-terracotta">Trending articles</p>
                <h2 id="trending-heading" className="mt-1 font-display text-2xl font-semibold">What readers are opening.</h2>
                <div className="mt-3 rounded-2xl bg-white/60 px-3">
                  {trending.map((item) => <MagazineCard key={item.id || item.slug} item={item} variant="row" />)}
                </div>
              </section>
              <section aria-labelledby="comics-heading">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-magazine-terracotta">Wasta Comics</p>
                    <h2 id="comics-heading" className="mt-1 font-display text-2xl font-semibold">Series worth following.</h2>
                  </div>
                  <Link to="/magazine/department/comics" className="text-2xs font-bold text-magazine-forest">All comics</Link>
                </div>
                {comics.length > 0 ? (
                  <div className="mt-3 flex gap-3 overflow-x-auto pb-2">
                    {comics.map((series) => (
                      <Link key={series.id} to={`/magazine/comics/${series.id}`} className="w-40 shrink-0">
                        <Media src={series.cover_url} alt="" className="aspect-[4/5] w-40 rounded-2xl object-cover" fallback={<div className="flex aspect-[4/5] w-40 flex-col justify-between rounded-2xl bg-magazine-gold p-3 text-magazine-charcoal"><span className="text-2xs font-bold">WASTA COMICS</span><span className="font-display text-lg font-semibold">{series.title}</span></div>} />
                        <span className="mt-2 block truncate text-xs font-bold">{series.title}</span>
                        <span className="text-2xs text-magazine-charcoal/60">{series.episode_count} episode{series.episode_count === 1 ? "" : "s"} · {series.creator?.name}</span>
                      </Link>
                    ))}
                  </div>
                ) : <p className="mt-3 text-sm text-magazine-charcoal/70">No comic series have been published yet. The first panel is waiting.</p>}
              </section>
            </div>

            <section aria-labelledby="contributors-heading" className="border-t border-magazine-forest/15 py-7">
              <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-magazine-terracotta">Featured contributors</p>
              <h2 id="contributors-heading" className="mt-1 font-display text-2xl font-semibold">The voices behind the pages.</h2>
              {creators.length > 0 ? (
                <div className="mt-4 flex gap-3 overflow-x-auto pb-2">
                  {creators.map((creator) => {
                    const handle = creator.handle;
                    return <Link key={handle} to={`/magazine/creators/${handle}`} className="flex w-52 shrink-0 items-center gap-3 rounded-2xl bg-white/60 p-3">
                      <Media src={creator.avatar_url || creator.logo_url} alt="" className="h-11 w-11 rounded-full object-cover" fallback={<span className="grid h-11 w-11 place-items-center rounded-full bg-magazine-forest font-display text-lg text-white">{(creator.name || "W")[0]}</span>} />
                      <span className="min-w-0"><span className="block truncate text-xs font-bold">{creator.name || creator.business_name || handle}</span><span className="block truncate text-2xs text-magazine-charcoal/60">@{handle}</span></span>
                    </Link>;
                  })}
                </div>
              ) : <p className="mt-3 text-sm text-magazine-charcoal/70">Contributor profiles appear as real publications are shared.</p>}
            </section>

            <section aria-labelledby="publish-heading" className="my-7 rounded-3xl bg-magazine-forest p-6 text-white sm:p-8">
              <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-magazine-gold">Your voice belongs here</p>
              <h2 id="publish-heading" className="mt-2 font-display text-3xl font-semibold">Publish with Wasta Magazine</h2>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/75">Free to read. Free to publish. Choose the form that fits your work, save a draft, preview it, and publish according to your permissions.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {MAGAZINE_FORMATS.map((format) => <span key={format.key} className="rounded-full border border-white/25 px-3 py-1 text-2xs font-semibold">{format.label}</span>)}
              </div>
              <Link to="/magazine/publish" className="ds-cta mt-5 !bg-magazine-gold !text-magazine-charcoal"><PenLine size={15} /> Start publishing</Link>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
