import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, PenLine } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import MagazineCard from "@/components/magazine/MagazineCard";
import Media from "@/components/ui/Media";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, editionsAPI, magazineAPI } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";

/** Creator identity, published work and the follow relationship in one place. */
export default function CreatorProfilePage() {
  const { handle } = useParams();
  const vendor = useAuthStore((state) => state.vendor);
  const token = useAuthStore((state) => state.token);
  const [profile, setProfile] = useState(null);
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({ display_name: "", biography: "", avatar_url: "", contributor_category: "writer", is_listed: false });
  const viewerHandle = String(vendor?.vendor_handle || "").trim().replace(/^@/, "").toLowerCase();
  const profileHandle = String(handle || "").trim().replace(/^@/, "").toLowerCase();
  const own = Boolean(viewerHandle && profileHandle && viewerHandle === profileHandle);
  const routeRef = useRef({ handle, own });
  const loadSequence = useRef(0);
  routeRef.current = { handle, own };

  const load = useCallback(async () => {
    // A slow response for the previous handle must never replace this route.
    if (routeRef.current.handle !== handle || routeRef.current.own !== own) return;
    const sequence = ++loadSequence.current;
    setError("");
    setProfile(null);
    setItems([]);
    setEditing(false);
    setBusy(false);
    setUploading(false);
    try {
      const [profileResponse, worksResponse] = await Promise.all([
        magazineAPI.creator(handle),
        own ? magazineAPI.mine() : magazineAPI.feed({ creator: handle, limit: 48 }),
      ]);
      if (sequence !== loadSequence.current || routeRef.current.handle !== handle || routeRef.current.own !== own) return;
      setProfile(profileResponse.data);
      setItems(own
        ? (worksResponse.data.items || []).filter((item) => item.status === "published")
        : (worksResponse.data.items || []));
      setForm({
        display_name: profileResponse.data.name || "", biography: profileResponse.data.biography || "",
        avatar_url: profileResponse.data.avatar_url || "", contributor_category: profileResponse.data.contributor_category || "writer",
        is_listed: profileResponse.data.listed || false,
      });
    } catch (err) {
      if (sequence === loadSequence.current && routeRef.current.handle === handle && routeRef.current.own === own) {
        setError(apiError(err, "This creator profile could not be opened."));
      }
    }
  }, [handle, own]);
  useEffect(() => {
    load();
    return () => { loadSequence.current += 1; };
  }, [load]);

  const follow = async () => {
    if (!token) return;
    const requestedHandle = handle;
    const requestedOwn = own;
    setBusy(true);
    try {
      await magazineAPI.follow(requestedHandle);
      if (routeRef.current.handle === requestedHandle && routeRef.current.own === requestedOwn) await load();
    } catch (err) {
      if (routeRef.current.handle === requestedHandle && routeRef.current.own === requestedOwn) {
        setError(apiError(err, "The follow could not be saved."));
      }
    } finally {
      if (routeRef.current.handle === requestedHandle && routeRef.current.own === requestedOwn) setBusy(false);
    }
  };
  const saveProfile = async (event) => {
    event.preventDefault();
    const requestedHandle = handle;
    const requestedOwn = own;
    setBusy(true); setError("");
    try {
      await magazineAPI.updateCreator(form);
      if (routeRef.current.handle !== requestedHandle || routeRef.current.own !== requestedOwn) return;
      setEditing(false);
      await load();
    } catch (err) {
      if (routeRef.current.handle === requestedHandle && routeRef.current.own === requestedOwn) {
        setError(apiError(err, "The creator profile could not be saved."));
      }
    } finally {
      if (routeRef.current.handle === requestedHandle && routeRef.current.own === requestedOwn) setBusy(false);
    }
  };
  const uploadAvatar = async (file) => {
    if (!file) return;
    const requestedHandle = handle;
    const requestedOwn = own;
    setUploading(true); setError("");
    try {
      const { data } = await editionsAPI.uploadMedia(file);
      if (routeRef.current.handle === requestedHandle && routeRef.current.own === requestedOwn) {
        setForm((current) => ({ ...current, avatar_url: data.url }));
      }
    } catch (err) {
      if (routeRef.current.handle === requestedHandle && routeRef.current.own === requestedOwn) {
        setError(apiError(err, "The profile photograph could not be uploaded."));
      }
    } finally {
      if (routeRef.current.handle === requestedHandle && routeRef.current.own === requestedOwn) setUploading(false);
    }
  };
  return <div className="magazine-editorial min-h-screen bg-magazine-cream pb-20 text-magazine-charcoal"><MagazineMasthead compact /><main className="mx-auto max-w-5xl px-4 sm:px-6">
    <Link to="/magazine" className="mt-5 inline-flex items-center gap-1 text-2xs font-bold text-magazine-forest"><ArrowLeft size={13} /> Wasta Magazine</Link>
    {error && <p role="alert" className="mt-4 rounded-xl bg-white p-4 text-sm text-danger">{error}</p>}
    {!profile && !error && <div className="py-16"><PageSpinner label="Opening the creator…" /></div>}
    {profile && <>
      <header className="mt-4 rounded-3xl bg-magazine-forest p-6 text-white sm:p-8">
        <div className="flex flex-wrap items-center gap-4"><Media src={profile.avatar_url || profile.logo_url} alt="" className="h-20 w-20 rounded-full object-cover" fallback={<span className="grid h-20 w-20 place-items-center rounded-full bg-magazine-gold font-display text-3xl text-magazine-charcoal">{(profile.name || profile.handle || "W")[0]}</span>} /><div className="min-w-0 flex-1"><p className="text-[0.62rem] font-bold uppercase tracking-[0.18em] text-magazine-gold">Wasta Magazine contributor</p><h1 className="mt-1 font-display text-3xl font-semibold">{profile.name}</h1><p className="mt-1 text-sm text-white/70">@{profile.handle} · {profile.contributor_category}</p></div>{own ? <Button type="button" variant="secondary" icon={PenLine} onClick={() => setEditing((value) => !value)}>{editing ? "Close editor" : "Edit profile"}</Button> : token ? <Button type="button" variant="secondary" onClick={follow} disabled={busy}>{profile.following ? "Following" : "Follow creator"}</Button> : <Link to="/auth" className="ds-cta-secondary !border-white/30 !bg-transparent !text-white hover:!bg-white/10 hover:!text-white">Sign in to follow</Link>}</div>
        <p className="mt-5 max-w-2xl text-sm leading-relaxed text-white/75">{profile.biography || "This contributor has published work on Wasta Magazine. Add a biography to tell readers more about their creative practice."}</p>
        <div className="mt-5 flex flex-wrap gap-4 text-2xs font-bold text-white/75"><span>{profile.publications} publication{profile.publications === 1 ? "" : "s"}</span><span>{profile.followers} follower{profile.followers === 1 ? "" : "s"}</span><span>{profile.listed ? "Public creator profile" : "Basic author profile"}</span></div>
      </header>

      {editing && own && <form onSubmit={saveProfile} className="mt-5 space-y-4 rounded-3xl border border-edge-1 bg-white/60 p-5"><h2 className="font-display text-2xl font-semibold">Edit your creator profile</h2><Input label="Display name" value={form.display_name} onChange={(event) => setForm({ ...form, display_name: event.target.value })} maxLength={120} /><label className="block text-2xs font-bold text-ink-2">Biography<textarea value={form.biography} onChange={(event) => setForm({ ...form, biography: event.target.value })} maxLength={4000} rows={5} className="mt-1 w-full rounded-xl border border-edge-2 p-3 text-sm font-normal leading-relaxed" /></label><Input label="Profile photograph URL" value={form.avatar_url} onChange={(event) => setForm({ ...form, avatar_url: event.target.value })} placeholder="https://… or /static/…" /><label className="ds-cta-secondary inline-flex cursor-pointer items-center gap-2 text-xs"><input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={(event) => { uploadAvatar(event.target.files?.[0]); event.target.value = ""; }} />{uploading ? "Uploading photograph…" : "Upload profile photograph"}</label><Input label="Contributor category" value={form.contributor_category} onChange={(event) => setForm({ ...form, contributor_category: event.target.value })} maxLength={40} /><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={form.is_listed} onChange={(event) => setForm({ ...form, is_listed: event.target.checked })} /> List my creator profile publicly</label><Button type="submit" disabled={busy}>Save creator profile</Button></form>}

      <section aria-labelledby="work-heading" className="mt-7"><p className="text-[0.62rem] font-bold uppercase tracking-[0.18em] text-magazine-terracotta-ink">Published work</p><h2 id="work-heading" className="mt-1 font-display text-2xl font-semibold">The creator&apos;s pages.</h2>{own && <Link to="/magazine/mine" className="mt-2 inline-flex min-h-11 text-2xs font-bold text-magazine-forest underline">My private work & drafts</Link>}{items.length > 0 ? <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">{items.map((item) => <MagazineCard key={item.id || item.slug} item={item} />)}</div> : <p className="mt-4 text-sm text-magazine-charcoal/80">No published magazine work is visible yet.</p>}</section>
    </>}
  </main></div>;
}
