import { useEffect, useState } from "react";
import { Bookmark, History, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import MagazineCard from "@/components/magazine/MagazineCard";
import WriterCard from "@/components/magazine/WriterCard";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, magazineAPI } from "@/lib/api";
import { clearReadingHistory, loadReadingHistory, magazineHistoryScope } from "@/lib/magazineLibrary";
import { magazineDate } from "@/lib/magazine";
import { useAuthStore } from "@/stores/authStore";

/** Saved readings are server-backed; history is explicitly device/account-local. */
export default function MagazineLibrary() {
  const token = useAuthStore((state) => state.token);
  const vendor = useAuthStore((state) => state.vendor);
  const scope = magazineHistoryScope(vendor);
  const [saved, setSaved] = useState(null);
  const [following, setFollowing] = useState(null);
  const [history, setHistory] = useState(() => loadReadingHistory(scope));
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => { setHistory(loadReadingHistory(scope)); }, [scope]);
  useEffect(() => {
    let alive = true;
    setError(""); setMessage("");
    if (!token) { setSaved([]); setFollowing([]); return () => { alive = false; }; }
    setSaved(null); setFollowing(null);
    const savedRequest = magazineAPI.bookmarks()
      .then(({ data }) => { if (alive) setSaved(data.items || []); })
      .catch((err) => { if (alive) setError(apiError(err, "Your saved readings could not be loaded.")); });
    const followingRequest = magazineAPI.following()
      .then(({ data }) => { if (alive) setFollowing(data.items || []); })
      .catch((err) => { if (alive) setError(apiError(err, "Followed writers could not be loaded.")); });
    Promise.all([savedRequest, followingRequest]);
    return () => { alive = false; };
  }, [token, reload]);

  const removeSaved = async (slug) => {
    if (busy) return;
    setBusy(slug); setError(""); setMessage("");
    try {
      await magazineAPI.bookmark(slug);
      setSaved((current) => (current || []).filter((item) => item.slug !== slug));
      setMessage("Removed from your saved readings.");
    } catch (err) { setError(apiError(err, "The saved reading could not be updated.")); }
    finally { setBusy(""); }
  };
  const follow = async (handle) => {
    if (busy) return;
    setBusy(handle); setError("");
    try {
      const { data } = await magazineAPI.follow(handle);
      setFollowing((current) => data.following
        ? (current || []).map((creator) => creator.handle === handle ? { ...creator, following: true } : creator)
        : (current || []).filter((creator) => creator.handle !== handle));
      setMessage(data.following ? "Writer followed." : "Writer unfollowed. Your saved readings are unchanged.");
    } catch (err) { setError(apiError(err, "The follow could not be updated.")); }
    finally { setBusy(""); }
  };
  const clearHistory = () => {
    clearReadingHistory(scope);
    setHistory([]);
    setMessage("Reading history cleared on this device or for this account.");
  };

  const savedItems = saved || [];
  const comics = savedItems.filter((item) => item.format === "comic");
  const stories = savedItems.filter((item) => item.format !== "comic");

  return (
    <div className="magazine-editorial min-h-screen pb-20" data-testid="magazine-library">
      <MagazineMasthead compact />
      <main className="mx-auto max-w-7xl px-4 sm:px-6">
        <header className="flex flex-wrap items-end justify-between gap-4 py-7 sm:py-9"><div><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Your reading library</p><h1 className="mt-2 font-display text-4xl font-semibold tracking-tight sm:text-5xl">Keep what moves you.</h1><p className="mt-3 max-w-2xl text-sm leading-relaxed text-magazine-ink/80">Saved stories and comics use your Wasta account. Reading history stays on this device or is scoped to your account on this browser.</p></div><Link to="/magazine/account" className="ds-cta-secondary min-h-11 !border-magazine-forest/30 !text-magazine-forest">My Wasta account</Link></header>
        {!token && <section className="mb-6 rounded-3xl bg-magazine-forest p-5 text-white"><h2 className="font-display text-2xl">Sign in to sync your saved readings.</h2><p className="mt-2 text-sm text-white/75">Your local history is still available below. No separate magazine account is needed.</p><Link to="/auth" state={{ from: "/magazine/saved" }} className="ds-cta mt-4 !bg-magazine-gold !text-magazine-ink">Sign in with Wasta</Link></section>}
        {error && <div role="alert" className="mb-5 rounded-2xl bg-magazine-paper p-4 text-sm text-danger"><p>{error}</p><button type="button" onClick={() => setReload((value) => value + 1)} className="mt-2 min-h-11 font-bold text-magazine-forest underline">Try again</button></div>}
        {message && <p role="status" className="mb-5 rounded-2xl bg-ok-soft p-3 text-sm text-ok">{message}</p>}

        <section aria-labelledby="saved-heading" className="py-5">
          <div className="flex items-end justify-between gap-3"><div><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink"><Bookmark size={13} className="mr-1 inline" /> Account library</p><h2 id="saved-heading" className="mt-1 font-display text-2xl font-semibold">Saved readings</h2></div>{savedItems.length > 0 && <span className="text-2xs text-magazine-ink/80">{savedItems.length} saved</span>}</div>
          {!token ? <p className="mt-4 text-sm text-magazine-ink/80">Sign in to see the readings saved to your Wasta account.</p> : saved === null && !error ? <div className="py-10"><PageSpinner label="Opening your saved readings…" /></div> : !error && savedItems.length === 0 ? <div className="mt-4 rounded-3xl border border-dashed border-magazine-forest/25 p-6"><h3 className="font-display text-2xl">Your library is ready for a first save.</h3><p className="mt-2 text-sm text-magazine-ink/80">Open a published story and choose Save. It will appear here.</p><Link to="/magazine/discover" className="ds-cta-secondary mt-4 inline-flex !border-magazine-forest/30 !text-magazine-forest">Find something to read</Link></div> : <><div className="mt-5 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">{stories.map((item) => <div key={item.id || item.slug}><MagazineCard item={item} /><button type="button" onClick={() => removeSaved(item.slug)} disabled={busy === item.slug} className="mt-2 min-h-11 text-2xs font-bold text-magazine-forest underline disabled:opacity-50">Remove saved</button></div>)}</div>{comics.length > 0 && <div className="mt-7"><h3 className="font-display text-xl font-semibold">Favorite comics</h3><div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">{comics.map((item) => <div key={item.id || item.slug}><MagazineCard item={item} /><button type="button" onClick={() => removeSaved(item.slug)} disabled={busy === item.slug} className="mt-2 min-h-11 text-2xs font-bold text-magazine-forest underline disabled:opacity-50">Remove saved</button></div>)}</div></div>}</>}
        </section>

        <section aria-labelledby="history-heading" className="mt-6 border-t border-magazine-forest/15 py-6">
          <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink"><History size={13} className="mr-1 inline" /> On this device / this browser</p><h2 id="history-heading" className="mt-1 font-display text-2xl font-semibold">Recent reading</h2><p className="mt-1 text-2xs text-magazine-ink/80">Device-local history · not synchronized to other devices</p></div>{history.length > 0 && <button type="button" onClick={clearHistory} className="inline-flex min-h-11 items-center gap-1 text-2xs font-bold text-magazine-forest underline"><Trash2 size={13} /> Clear history</button>}</div>
          {history.length > 0 ? <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">{history.map((item) => <div key={item.slug}><MagazineCard item={item} /><p className="mt-1 text-2xs text-magazine-ink/80">Read {magazineDate(item.read_at)}</p></div>)}</div> : <p className="mt-4 text-sm text-magazine-ink/80">No reading history on this browser yet. Successfully opened published stories will appear here.</p>}
        </section>

        <section aria-labelledby="following-heading" className="mt-6 border-t border-magazine-forest/15 py-6">
          <div className="flex items-end justify-between gap-3"><div><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Your network</p><h2 id="following-heading" className="mt-1 font-display text-2xl font-semibold">Followed writers</h2></div><Link to="/magazine/writers" className="min-h-11 text-2xs font-bold text-magazine-forest">Find writers</Link></div>
          {!token ? <p className="mt-4 text-sm text-magazine-ink/80">Sign in to see the writers you follow.</p> : following === null && !error ? <div className="py-8"><PageSpinner label="Opening followed writers…" /></div> : !error && (following || []).length === 0 ? <p className="mt-4 text-sm text-magazine-ink/80">You are not following a listed writer yet.</p> : <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{(following || []).map((creator) => <WriterCard key={creator.handle} creator={creator} onFollow={follow} busy={busy === creator.handle} signedIn />)}</div>}
        </section>
      </main>
    </div>
  );
}
