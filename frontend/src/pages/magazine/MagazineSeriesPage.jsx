import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, PenLine, Save } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import MagazineCard from "@/components/magazine/MagazineCard";
import Media from "@/components/ui/Media";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, magazineAPI } from "@/lib/api";
import { magazineHref } from "@/lib/magazine";
import { useAuthStore } from "@/stores/authStore";

const cleanHandle = (value = "") => String(value || "").trim().replace(/^@/, "").toLowerCase();

/** A comic series is an ordered reading destination with real creator tools. */
export default function MagazineSeriesPage() {
  const { seriesId } = useParams();
  const vendor = useAuthStore((state) => state.vendor);
  const token = useAuthStore((state) => state.token);
  const [series, setSeries] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", cover_url: "", status: "draft" });
  const routeRef = useRef(seriesId);
  const loadSequence = useRef(0);
  routeRef.current = seriesId;

  const load = useCallback(async () => {
    // Clear route-specific controls as well as cards when the series changes.
    if (routeRef.current !== seriesId) return;
    const sequence = ++loadSequence.current;
    setError("");
    setSeries(null);
    setCanManage(false);
    setEditing(false);
    setMessage("");
    setBusy("");
    try {
      const [{ data }] = await Promise.all([
        magazineAPI.comic(seriesId),
        token ? magazineAPI.myRole().catch(() => null) : Promise.resolve(null),
      ]);
      if (sequence !== loadSequence.current || routeRef.current !== seriesId) return;
      setSeries(data);
      setForm({
        title: data.title || "", description: data.description || "",
        cover_url: data.cover_url || "", status: data.status || "draft",
      });
      const viewerHandle = cleanHandle(vendor?.vendor_handle);
      const creatorHandle = cleanHandle(data.creator?.handle);
      const own = Boolean(viewerHandle && creatorHandle && viewerHandle === creatorHandle);
      setCanManage(Boolean(own || data.viewer?.can_review));
    } catch (err) {
      if (sequence === loadSequence.current && routeRef.current === seriesId && err?.response?.status !== 401) {
        setError(apiError(err, "This comic series could not be opened."));
      }
    }
  }, [seriesId, token, vendor?.vendor_handle]);

  useEffect(() => {
    load();
    return () => { loadSequence.current += 1; };
  }, [load]);

  const saveSeries = async (event) => {
    event.preventDefault();
    const requestedSeries = seriesId;
    setBusy("series"); setError(""); setMessage("");
    try {
      const { data } = await magazineAPI.updateComic(requestedSeries, form);
      if (routeRef.current !== requestedSeries) return;
      setSeries(data);
      setEditing(false);
      setMessage("Series details saved.");
    } catch (err) {
      if (routeRef.current === requestedSeries) setError(apiError(err, "The series could not be saved."));
    } finally {
      if (routeRef.current === requestedSeries) setBusy("");
    }
  };

  const reorder = async (from, direction) => {
    const requestedSeries = seriesId;
    const ids = (series.episodes || []).map((episode) => episode.id);
    const target = from + direction;
    if (target < 0 || target >= ids.length) return;
    [ids[from], ids[target]] = [ids[target], ids[from]];
    setBusy("reorder"); setError(""); setMessage("");
    try {
      const { data } = await magazineAPI.reorderComic(requestedSeries, ids);
      if (routeRef.current !== requestedSeries) return;
      setSeries(data);
      setMessage("Reading order saved.");
    } catch (err) {
      if (routeRef.current === requestedSeries) setError(apiError(err, "The episode order could not be saved."));
    } finally {
      if (routeRef.current === requestedSeries) setBusy("");
    }
  };

  return <div className="magazine-editorial min-h-screen bg-magazine-cream pb-20 text-magazine-charcoal" data-testid="magazine-series">
    <MagazineMasthead compact />
    <main className="mx-auto max-w-5xl px-4 sm:px-6">
      <Link to="/magazine/department/comics" className="mt-5 inline-flex items-center gap-1 text-2xs font-bold text-magazine-forest"><ArrowLeft size={13} /> Wasta Comics</Link>
      {error && <p role="alert" className="mt-5 rounded-xl bg-white p-4 text-sm text-danger">{error}</p>}
      {message && <p role="status" className="mt-5 rounded-xl bg-white p-4 text-sm text-magazine-forest">{message}</p>}
      {!series && !error && <div className="py-16"><PageSpinner label="Opening the comic series…" /></div>}
      {series && <>
        <header className="mt-4 grid gap-5 rounded-3xl bg-magazine-gold p-5 sm:grid-cols-[220px_1fr] sm:p-6">
          <Media src={series.cover_url} alt="" className="aspect-[4/5] w-full rounded-2xl object-cover" fallback={<div className="flex aspect-[4/5] w-full flex-col justify-between rounded-2xl bg-magazine-forest p-4 text-white"><span className="text-2xs font-bold">WASTA COMICS</span><span className="font-display text-2xl">{series.title}</span></div>} />
          <div className="flex flex-col justify-center">
            <p className="text-[0.62rem] font-bold uppercase tracking-[0.18em] text-magazine-charcoal/80">Original comic series</p>
            <h1 className="mt-2 font-display text-4xl font-semibold">{series.title}</h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-magazine-charcoal/80">{series.description}</p>
            <p className="mt-3 text-2xs font-bold">By {series.creator?.name || series.creator?.handle}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {canManage && <Button type="button" size="sm" variant="secondary" icon={PenLine} onClick={() => setEditing((value) => !value)}>{editing ? "Close series editor" : "Edit series"}</Button>}
              {canManage && <Link to={`/magazine/publish?format=comic&series=${series.id}`} className="ds-cta min-h-11 !bg-magazine-forest px-3 text-xs"><PenLine size={14} /> Add an episode</Link>}
            </div>
          </div>
        </header>

        {editing && canManage && <form onSubmit={saveSeries} className="mt-5 space-y-4 rounded-3xl border border-edge-1 bg-white/60 p-5" data-testid="series-editor">
          <h2 className="font-display text-2xl font-semibold">Series details</h2>
          <Input label="Series title" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} required maxLength={200} />
          <label className="block text-2xs font-bold text-ink-2">Description<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} rows={4} maxLength={4000} className="mt-1 w-full rounded-xl border border-edge-2 p-3 text-sm font-normal" /></label>
          <Input label="Cover URL" value={form.cover_url} onChange={(event) => setForm({ ...form, cover_url: event.target.value })} placeholder="https://… or /static/…" />
          <label className="block text-2xs font-bold text-ink-2">Series status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })} className="mt-1 w-full rounded-xl border border-edge-2 bg-white p-2.5 text-sm font-normal"><option value="draft">Draft</option><option value="published">Published</option><option value="removed">Removed</option></select></label>
          <Button type="submit" icon={Save} disabled={busy === "series" || form.title.trim().length < 3}>Save series</Button>
        </form>}

        <section aria-labelledby="episodes-heading" className="mt-7">
          <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[0.62rem] font-bold uppercase tracking-[0.18em] text-magazine-terracotta-ink">Episodes</p><h2 id="episodes-heading" className="mt-1 font-display text-2xl font-semibold">Read in order.</h2></div><span className="text-2xs text-magazine-charcoal/80">{(series.episodes || []).filter((episode) => episode.status === "published").length} published</span></div>
          {canManage && (series.episodes || []).length > 1 && <p className="mt-2 text-2xs text-ink-4">Use the arrows to set the reading order. Every episode is included in the saved sequence.</p>}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">{(series.episodes || []).map((episode, index) => <div key={episode.id} className="relative">
            <MagazineCard item={episode} />
            {canManage && <div className="mt-2 flex items-center gap-1"><span className="mr-auto text-2xs font-bold text-ink-4">Position {index + 1}{episode.status !== "published" ? ` · ${episode.status}` : ""}</span><button type="button" aria-label={`Move ${episode.title} up`} disabled={busy === "reorder" || index === 0} onClick={() => reorder(index, -1)} className="ds-tap-icon"><ArrowUp size={14} /></button><button type="button" aria-label={`Move ${episode.title} down`} disabled={busy === "reorder" || index === (series.episodes.length - 1)} onClick={() => reorder(index, 1)} className="ds-tap-icon"><ArrowDown size={14} /></button></div>}
          </div>)}</div>
          {series.episodes?.length === 0 && <p className="mt-4 rounded-2xl border border-dashed border-magazine-forest/20 p-5 text-sm">The first episode has not been published yet.</p>}
        </section>
        {!canManage && series.episodes?.[0]?.slug && <p className="mt-6 text-2xs text-magazine-charcoal/80">Episodes are shown in their published reading order. <Link to={magazineHref(series.episodes[0].slug)} className="font-bold text-magazine-forest">Open the first episode</Link></p>}
      </>}
    </main>
  </div>;
}
