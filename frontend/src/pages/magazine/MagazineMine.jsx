import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import MagazineCard from "@/components/magazine/MagazineCard";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, magazineAPI } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";

/** The signed-in owner's complete magazine work, including private drafts. */
export default function MagazineMine() {
  const token = useAuthStore((state) => state.token);
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setError("");
    if (!token) {
      setItems([]);
      return () => { alive = false; };
    }
    setItems(null);
    magazineAPI.mine().then(({ data }) => {
      if (alive) setItems(data.items || []);
    }).catch((err) => {
      if (alive) {
        setItems(null);
        setError(apiError(err, "Your magazine work could not be loaded."));
      }
    });
    return () => { alive = false; };
  }, [token, reload]);

  const published = (items || []).filter((item) => item.status === "published");
  const privateWork = (items || []).filter((item) => item.status !== "published");

  return (
    <div className="magazine-editorial min-h-screen pb-20" data-testid="magazine-mine">
      <MagazineMasthead compact />
      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <header className="flex flex-wrap items-end justify-between gap-4 py-7 sm:py-9">
          <div><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Your magazine desk</p><h1 className="mt-2 font-display text-4xl font-semibold sm:text-5xl">My work.</h1><p className="mt-3 max-w-2xl text-sm leading-relaxed text-magazine-ink/80">Published pages and private drafts from your existing Wasta account.</p></div>
          <Link to="/magazine/publish" className="ds-cta min-h-11 !bg-magazine-forest">Open publishing studio</Link>
        </header>
        {!token ? <section className="rounded-3xl bg-magazine-forest p-6 text-white"><h2 className="font-display text-2xl">Sign in to see your work.</h2><p className="mt-2 text-sm text-white/75">Drafts and review states are never public magazine cards.</p><Link to="/auth" state={{ from: "/magazine/mine" }} className="ds-cta mt-4 !bg-magazine-gold !text-magazine-ink">Sign in with Wasta</Link></section> : <>
          {error && <div role="alert" className="mb-5 rounded-2xl bg-magazine-paper p-4 text-sm text-danger"><p>{error}</p><button type="button" onClick={() => setReload((value) => value + 1)} className="mt-2 min-h-11 font-bold underline">Try again</button></div>}
          {items === null && !error ? <div className="py-16"><PageSpinner label="Opening your magazine work…" /></div> : items !== null && <>
            <section aria-labelledby="mine-published-heading" className="py-5"><h2 id="mine-published-heading" className="font-display text-2xl">Published work</h2>{published.length ? <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">{published.map((item) => <MagazineCard key={item.id || item.slug} item={item} />)}</div> : <p className="mt-3 text-sm text-magazine-ink/80">No published magazine work yet.</p>}</section>
            <section aria-labelledby="mine-private-heading" className="mt-6 border-t border-magazine-forest/15 pt-6"><h2 id="mine-private-heading" className="font-display text-2xl">Private drafts & review</h2><p className="mt-1 text-2xs text-magazine-ink/80">Visible only to you and authorized editors.</p>{privateWork.length ? <div className="mt-4 space-y-2">{privateWork.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-magazine-forest/15 bg-magazine-paper/70 p-4"><div><p className="text-sm font-bold">{item.title}</p><p className="mt-1 text-2xs capitalize text-magazine-ink/80">{item.status}{item.review_status ? ` · ${item.review_status.replaceAll("_", " ")}` : ""}</p></div><Link to={`/magazine/publish?edit=${item.id}`} className="min-h-11 text-2xs font-bold text-magazine-forest underline">Continue</Link></div>)}</div> : <p className="mt-3 text-sm text-magazine-ink/80">No private drafts or review items.</p>}</section>
          </>}
        </>}
      </main>
    </div>
  );
}
