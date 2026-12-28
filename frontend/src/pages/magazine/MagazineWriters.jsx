import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import WriterCard from "@/components/magazine/WriterCard";
import Input from "@/components/ui/Input";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, magazineAPI } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";

/** A real writer directory, not an invented reputation leaderboard. */
export default function MagazineWriters() {
  const token = useAuthStore((state) => state.token);
  const navigate = useNavigate();
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setItems(null); setError("");
    magazineAPI.creators({ q: query || undefined, limit: 48 })
      .then(({ data }) => { if (alive) { setItems(data.items || []); setTotal(data.total || 0); } })
      .catch((err) => { if (alive) setError(apiError(err, "The writer directory could not be loaded.")); });
    return () => { alive = false; };
  }, [query, reload]);

  const follow = async (handle) => {
    if (!token) { navigate("/auth", { state: { from: "/magazine/writers" } }); return; }
    if (busy) return;
    setBusy(handle); setError("");
    try {
      const { data } = await magazineAPI.follow(handle);
      setItems((current) => (current || []).map((creator) => creator.handle === handle
        ? {
            ...creator,
            following: data.following,
            followers: Math.max(0, (creator.followers || 0) + (data.following ? 1 : -1)),
          }
        : creator));
    } catch (err) { setError(apiError(err, "The follow could not be saved.")); }
    finally { setBusy(""); }
  };

  return (
    <div className="magazine-editorial min-h-screen pb-20" data-testid="magazine-writers">
      <MagazineMasthead compact />
      <main className="mx-auto max-w-7xl px-4 sm:px-6">
        <header className="py-7 sm:py-9"><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">The contributors</p><h1 className="mt-2 font-display text-4xl font-semibold tracking-tight sm:text-5xl">Meet the voices.</h1><p className="mt-3 max-w-2xl text-sm leading-relaxed text-magazine-ink/80">Follow real writers, illustrators and storytellers. Profiles and counts come from their published Wasta work.</p></header>
        <form onSubmit={(event) => { event.preventDefault(); setQuery(term.trim()); }} className="flex flex-col gap-3 rounded-3xl border border-magazine-forest/15 bg-magazine-paper/70 p-4 sm:flex-row"><Input icon={Search} value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Search writers, specialties and handles" aria-label="Search writers" wrapperClassName="flex-1" /><button type="submit" className="ds-cta min-h-11 !bg-magazine-forest">Search writers</button>{query && <button type="button" onClick={() => { setTerm(""); setQuery(""); }} className="min-h-11 text-2xs font-bold text-magazine-forest underline">Clear</button>}</form>
        {error && <div role="alert" className="mt-5 rounded-2xl bg-magazine-paper p-4 text-sm text-danger"><p>{error}</p><button type="button" onClick={() => setReload((value) => value + 1)} className="mt-2 min-h-11 font-bold text-magazine-forest underline">Try again</button></div>}
        {items === null && !error && <div className="py-16"><PageSpinner label="Opening the contributor directory…" /></div>}
        {items && !error && <section aria-labelledby="writers-heading" className="py-6"><div className="flex items-end justify-between gap-3"><h2 id="writers-heading" className="font-display text-2xl font-semibold">Published voices</h2><span className="text-2xs text-magazine-ink/80">{total} profile{total === 1 ? "" : "s"}</span></div>{items.length > 0 ? <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map((creator) => <WriterCard key={creator.handle} creator={creator} onFollow={follow} busy={busy === creator.handle} signedIn={Boolean(token)} />)}</div> : <div className="mt-5 rounded-3xl border border-dashed border-magazine-forest/25 p-6 text-center"><h3 className="font-display text-2xl">No listed contributors match yet.</h3><p className="mt-2 text-sm text-magazine-ink/80">Try another search, or publish your own work and list your creator profile.</p></div>}</section>}
      </main>
    </div>
  );
}
