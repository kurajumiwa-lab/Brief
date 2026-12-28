import { useEffect, useState } from "react";
import { ArrowLeft, Search } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import MagazineCard from "@/components/magazine/MagazineCard";
import Input from "@/components/ui/Input";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, magazineAPI } from "@/lib/api";
import { DEPARTMENT_BY_KEY, MAGAZINE_FORMATS } from "@/lib/magazine";

/** A department is a real filtered feed, with its own editorial identity. */
export default function MagazineDepartment() {
  const { department: key } = useParams();
  const department = DEPARTMENT_BY_KEY[key];
  const [items, setItems] = useState(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  const [format, setFormat] = useState("");
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    // A department is a new reading destination, not a pagination request
    // against the previous department's cards.
    setItems(null);
    setOffset(0);
    setFormat("");
    setQuery("");
    setTerm("");
  }, [key]);

  useEffect(() => {
    if (!department) return undefined;
    let alive = true;
    setError("");
    if (offset === 0) setItems(null);
    magazineAPI.feed({ department: key, format: format || undefined, q: query || undefined, offset, limit: 24 })
      .then(({ data }) => {
        if (!alive) return;
        setItems((current) => offset === 0 ? (data.items || []) : [...(current || []), ...(data.items || [])]);
        setTotal(data.total || 0);
      })
      .catch((err) => { if (alive) setError(apiError(err, "This department could not be loaded.")); });
    return () => { alive = false; };
  }, [department, key, format, query, offset]);

  if (!department) {
    return <div className="magazine-editorial min-h-screen bg-magazine-cream"><MagazineMasthead compact /><main className="mx-auto max-w-3xl px-4 py-16"><h1 className="font-display text-3xl">That department is not on the masthead.</h1><Link to="/magazine" className="ds-cta mt-5 !bg-magazine-forest">Return to the cover</Link></main></div>;
  }

  const formats = MAGAZINE_FORMATS.filter((item) => item.department === key);
  const loadMore = () => setOffset((value) => value + 24);

  return (
    <div className="magazine-editorial min-h-screen bg-magazine-cream pb-20 text-magazine-charcoal" data-testid="magazine-department">
      <MagazineMasthead compact />
      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <Link to="/magazine" className="mt-5 inline-flex items-center gap-1 text-2xs font-bold text-magazine-forest"><ArrowLeft size={13} /> Back to the cover</Link>
        <header className={`mt-4 rounded-3xl p-6 sm:p-8 ${department.className}`}>
          <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em]">Wasta Magazine · Department</p>
          <h1 className="mt-2 font-display text-3xl font-semibold sm:text-4xl">{department.name}</h1>
          <p className="mt-3 max-w-2xl text-sm font-semibold">{department.tagline}</p>
          <p className="mt-2 max-w-2xl text-xs leading-relaxed opacity-80">{department.description}</p>
        </header>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <form onSubmit={(event) => { event.preventDefault(); setQuery(term.trim()); setOffset(0); }} className="flex flex-1 gap-2">
            <Input icon={Search} value={term} onChange={(event) => setTerm(event.target.value)} placeholder={`Search ${department.shortName}`} aria-label={`Search ${department.name}`} wrapperClassName="flex-1" />
            <button type="submit" className="ds-cta-secondary !border-magazine-forest/30 !text-magazine-forest">Search</button>
          </form>
          {formats.length > 1 && <div className="flex gap-1.5 overflow-x-auto" aria-label="Filter by format">
            <button type="button" onClick={() => { setFormat(""); setOffset(0); }} aria-pressed={!format} className="shrink-0 rounded-full border border-magazine-forest/25 px-3 py-1.5 text-2xs font-bold aria-pressed:bg-magazine-forest aria-pressed:text-white">All</button>
            {formats.map((item) => <button key={item.key} type="button" onClick={() => { setFormat(item.key); setOffset(0); }} aria-pressed={format === item.key} className="shrink-0 rounded-full border border-magazine-forest/25 px-3 py-1.5 text-2xs font-bold aria-pressed:bg-magazine-forest aria-pressed:text-white">{item.label}</button>)}
          </div>}
        </div>

        {error && <p role="alert" className="mt-5 rounded-xl bg-white p-4 text-sm text-danger">{error}</p>}
        {items === null && !error && <div className="py-16"><PageSpinner label="Opening this department…" /></div>}
        {items && items.length > 0 && (
          <>
            <p className="mt-5 text-2xs text-magazine-charcoal/80">{total} publication{total === 1 ? "" : "s"} in this department</p>
            <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
              {items.map((item) => <MagazineCard key={item.id || item.slug} item={item} />)}
            </div>
            {items.length < total && <button type="button" onClick={loadMore} className="ds-cta-secondary mx-auto mt-6 flex !border-magazine-forest/30 !text-magazine-forest">Load more</button>}
          </>
        )}
        {items && items.length === 0 && !error && (
          <div className="mt-6 rounded-3xl border border-magazine-forest/20 bg-white/60 p-6 text-center">
            <h2 className="font-display text-2xl">This desk is quiet for now.</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-magazine-charcoal/80">No published records match this view. Try another department or publish the first piece.</p>
            <Link to={`/magazine/publish?format=${department.format}`} className="ds-cta mt-4 !bg-magazine-forest">Publish to {department.shortName}</Link>
          </div>
        )}
      </main>
    </div>
  );
}
