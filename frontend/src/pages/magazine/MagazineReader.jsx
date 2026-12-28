import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Bookmark, Check, Flag, Heart, Maximize2, MessageCircle, Share2, X } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import MagazineCard from "@/components/magazine/MagazineCard";
import ComicPanelReader from "@/components/magazine/ComicPanelReader";
import Media from "@/components/ui/Media";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, magazineAPI } from "@/lib/api";
import { departmentLabel, formatLabel, isSatire, magazineDate, magazineHref, readingMinutes } from "@/lib/magazine";
import { magazineHistoryScope, recordReading } from "@/lib/magazineLibrary";
import { useAuthStore } from "@/stores/authStore";

/** A real publication reader. Text is rendered as text, never injected HTML. */
export default function MagazineReader() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const token = useAuthStore((state) => state.token);
  const vendor = useAuthStore((state) => state.vendor);
  const scope = magazineHistoryScope(vendor);
  const [item, setItem] = useState(null);
  const [error, setError] = useState("");
  const [comment, setComment] = useState("");
  const [commentError, setCommentError] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("copyright");
  const [reportDetails, setReportDetails] = useState("");
  const [reportError, setReportError] = useState("");
  const [reportMessage, setReportMessage] = useState("");
  const [related, setRelated] = useState(null);
  const [relatedError, setRelatedError] = useState("");
  const [relatedReload, setRelatedReload] = useState(0);
  const [series, setSeries] = useState(null);
  const [focus, setFocus] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let alive = true;
    setItem(null); setError(""); setRelated(null); setSeries(null); setFocus(false); setProgress(0);
    magazineAPI.read(slug).then(({ data }) => {
      if (!alive) return;
      setItem(data);
      // Only a successfully opened published record becomes local history.
      recordReading(data, scope);
    }).catch((err) => { if (alive) setError(apiError(err, "This publication could not be opened.")); });
    return () => { alive = false; };
  }, [slug, scope]);

  const itemSlug = item?.slug;
  const itemDepartment = item?.department;
  const itemFormat = item?.format;
  const itemSeriesId = item?.comic_series_id;
  useEffect(() => {
    if (!itemSlug) return undefined;
    let alive = true;
    setRelated(null); setRelatedError(""); setSeries(null);
    magazineAPI.feed({ department: itemDepartment || undefined, limit: 4 })
      .then(({ data }) => { if (alive) setRelated((data.items || []).filter((entry) => entry.slug !== itemSlug).slice(0, 3)); })
      .catch((err) => { if (alive) setRelatedError(apiError(err, "Related stories could not be loaded.")); });
    if (itemFormat === "comic" && itemSeriesId) {
      magazineAPI.comic(itemSeriesId).then(({ data }) => { if (alive) setSeries(data); }).catch(() => {});
    }
    return () => { alive = false; };
  }, [itemSlug, itemDepartment, itemFormat, itemSeriesId, relatedReload]);

  useEffect(() => {
    if (!itemSlug) return undefined;
    const update = () => {
      const root = document.documentElement;
      const maximum = root.scrollHeight - window.innerHeight;
      setProgress(maximum > 0 ? Math.min(100, Math.max(0, (window.scrollY / maximum) * 100)) : 100);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("scroll", update); window.removeEventListener("resize", update); };
  }, [itemSlug, focus]);

  const shareUrl = useMemo(() => `${window.location.origin}/magazine/${slug}`, [slug]);

  if (error && !item) {
    return <div className="magazine-editorial min-h-screen"><div className="magazine-chrome"><MagazineMasthead compact title="Publication unavailable · Wasta Magazine" description="This publication could not be opened. Return to Wasta Magazine to find a published story." image="" type="website" /></div><main className="mx-auto max-w-2xl px-4 py-16"><p role="alert" className="rounded-2xl bg-magazine-paper p-5 text-sm text-danger">{error}</p><Link to="/magazine" className="ds-cta mt-5 !bg-magazine-forest">Back to the magazine</Link></main></div>;
  }
  if (!item) return <div className="magazine-editorial min-h-screen"><div className="magazine-chrome"><MagazineMasthead compact title="Opening publication · Wasta Magazine" description="Opening a published Wasta Magazine story." image="" /></div><div className="py-20"><PageSpinner label="Opening the publication…" /></div></div>;

  const engagement = item.engagement || {};
  const creator = item.creator || item.publisher || {};
  const ownCreator = Boolean(creator.handle) && String(vendor?.vendor_handle || "").trim().replace(/^@/, "").toLowerCase()
    === String(creator.handle).trim().replace(/^@/, "").toLowerCase();
  const requireAuth = () => {
    if (token) return true;
    navigate("/auth", { state: { from: `/magazine/${slug}` } });
    return false;
  };
  const act = async (kind) => {
    if (!requireAuth() || busy) return;
    setBusy(kind); setError("");
    try {
      const { data } = await magazineAPI[kind](slug);
      setItem((current) => ({
        ...current,
        engagement: {
          ...current.engagement,
          liked: kind === "like" ? data.active : current.engagement?.liked,
          bookmarked: kind === "bookmark" ? data.active : current.engagement?.bookmarked,
          likes: kind === "like" ? Math.max(0, (current.engagement?.likes || 0) + (data.active ? 1 : -1)) : current.engagement?.likes,
          bookmarks: kind === "bookmark" ? Math.max(0, (current.engagement?.bookmarks || 0) + (data.active ? 1 : -1)) : current.engagement?.bookmarks,
        },
      }));
    } catch (err) { setError(apiError(err, "That action could not be saved.")); }
    finally { setBusy(""); }
  };
  const share = async () => {
    const text = `${item.title} — Wasta Magazine`;
    try {
      if (navigator.share) await navigator.share({ title: item.title, text, url: shareUrl });
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${text} ${shareUrl}`);
        setShared(true);
        setTimeout(() => setShared(false), 2500);
      } else setError("Sharing is not available in this browser. You can copy the address from your browser.");
    } catch (err) {
      if (err?.name !== "AbortError") setError("Sharing is not available in this browser. You can copy the address from your browser.");
    }
  };
  const shareWhatsApp = () => {
    const text = `${item.title} — Wasta Magazine ${shareUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };
  const follow = async () => {
    if (!requireAuth() || busy) return;
    setBusy("follow");
    try {
      const { data } = await magazineAPI.follow(creator.handle);
      setItem((current) => ({ ...current, creator: { ...current.creator, following: data.following } }));
    } catch (err) { setError(apiError(err, "The creator could not be followed.")); }
    finally { setBusy(""); }
  };
  const addComment = async (event) => {
    event.preventDefault();
    if (!requireAuth() || !comment.trim() || busy) return;
    setBusy("comment"); setCommentError("");
    try {
      const { data } = await magazineAPI.comment(slug, comment.trim());
      setItem((current) => ({
        ...current,
        comments: [data, ...(current.comments || [])],
        engagement: { ...current.engagement, comments: (current.engagement?.comments || 0) + 1 },
      }));
      setComment("");
    } catch (err) { setCommentError(apiError(err, "Your comment could not be posted.")); }
    finally { setBusy(""); }
  };
  const submitReport = async (event) => {
    event.preventDefault();
    if (!requireAuth() || busy) return;
    setBusy("report"); setReportError(""); setReportMessage("");
    try {
      await magazineAPI.report(slug, { reason: reportReason, details: reportDetails.trim() });
      setReportMessage("Report sent to the editorial desk. Thank you.");
      setReportDetails(""); setReportOpen(false);
    } catch (err) { setReportError(apiError(err, "The report could not be sent.")); }
    finally { setBusy(""); }
  };

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: item.title,
    description: item.summary || undefined,
    image: item.cover_url || undefined,
    datePublished: item.published_at || undefined,
    author: { "@type": "Person", name: creator.name || creator.handle, url: `${window.location.origin}/magazine/creators/${encodeURIComponent(creator.handle || "")}` },
    publisher: { "@type": "Organization", name: "Wasta Magazine" },
    mainEntityOfPage: shareUrl,
  };
  const seriesEpisodes = (series?.episodes || []).filter((episode) => episode.status === "published");
  const seriesPosition = seriesEpisodes.findIndex((episode) => episode.slug === item.slug);
  const previousEpisode = seriesPosition > 0 ? seriesEpisodes[seriesPosition - 1] : null;
  const nextEpisode = seriesPosition >= 0 ? seriesEpisodes[seriesPosition + 1] : null;

  return (
    <div className={`magazine-editorial min-h-screen pb-20 ${focus ? "magazine-focus" : ""}`} data-testid="magazine-reader" data-format={item.format}>
      <div className="magazine-progress" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}><span style={{ width: `${progress}%` }} /></div>
      <div className="magazine-chrome"><MagazineMasthead compact title={`${item.title} · Wasta Magazine`} description={item.summary || "Wasta Magazine — Ideas. Stories. Laughter. Perspectives."} image={item.cover_url || ""} type="article" /></div>
      <button type="button" onClick={() => setFocus(false)} className="magazine-focus-exit hidden min-h-11 items-center gap-1 px-4 py-3 text-2xs font-bold text-magazine-forest"><X size={15} /> Exit focus</button>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026") }} />
      <main className="mx-auto max-w-4xl px-4 sm:px-6">
        <Link to={item.department ? `/magazine/department/${item.department}` : "/magazine"} className="magazine-chrome mt-5 inline-flex min-h-11 items-center gap-1 text-2xs font-bold text-magazine-forest"><ArrowLeft size={13} /> Back to {departmentLabel(item.department)}</Link>
        <article className="mt-4">
          <header>
            <div className="flex flex-wrap items-center gap-2 text-[0.68rem] font-bold uppercase tracking-[0.16em]">
              <span className="text-magazine-earth-ink">{formatLabel(item.format)}</span><span>·</span><span>{departmentLabel(item.department)}</span>
              {isSatire(item) && <span className="rounded-full bg-magazine-terracotta px-2 py-1 text-white">Satire · parody</span>}
              {item.format === "opinion" && <span className="rounded-full bg-magazine-violet px-2 py-1 text-white">Opinion</span>}
            </div>
            {isSatire(item) && <p className="mt-3 rounded-xl border border-magazine-terracotta/30 bg-magazine-terracotta/10 p-3 text-xs font-semibold text-magazine-terracotta-ink">Satire and parody — this is commentary, not factual reporting.</p>}
            {item.format === "opinion" && <p className="mt-3 rounded-xl border border-magazine-violet/20 bg-magazine-violet/10 p-3 text-xs font-semibold text-magazine-violet">Opinion — this is the contributor&apos;s viewpoint, not a news report.</p>}
            <h1 className="mt-3 font-display text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">{item.title}</h1>
            {item.summary && <p className="mt-4 text-base leading-relaxed text-magazine-ink/80">{item.summary}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-2xs text-magazine-ink/80">
              <Link to={`/magazine/creators/${encodeURIComponent(creator.handle || "")}`} className="font-bold text-magazine-forest">By {creator.name || creator.handle}</Link>
              {item.published_at && <span>{magazineDate(item.published_at)}</span>}<span>{readingMinutes(item)} min read</span>
              {item.format === "comic" && item.episode_number && <span>Episode {item.episode_number}</span>}
            </div>
            {item.attribution && <p className="mt-3 text-2xs text-magazine-ink/80">Attribution: {item.attribution}</p>}
          </header>

          {item.cover_url && item.format !== "comic" && <Media src={item.cover_url} alt={item.title} loading="eager" className="mt-6 aspect-[16/9] w-full rounded-3xl object-cover" fallback={<div className="mt-6 flex aspect-[16/9] w-full items-end rounded-3xl bg-magazine-forest p-6 font-display text-3xl text-white">{item.title}</div>} />}

          {item.format === "comic" && seriesPosition >= 0 && <nav aria-label="Comic episodes" className="mt-6 flex flex-wrap justify-between gap-2">{previousEpisode ? <Link to={magazineHref(previousEpisode.slug)} className="min-h-11 rounded-full border border-magazine-forest/25 px-3 py-2 text-2xs font-bold text-magazine-forest">← Episode {previousEpisode.episode_number}</Link> : <span />}{nextEpisode && <Link to={magazineHref(nextEpisode.slug)} className="min-h-11 rounded-full border border-magazine-forest/25 px-3 py-2 text-2xs font-bold text-magazine-forest">Episode {nextEpisode.episode_number} →</Link>}</nav>}
          <div className="mt-6"><PublicationBody item={item} /></div>

          <div className="mt-7 flex flex-wrap items-center gap-2 border-y border-magazine-forest/15 py-4">
            <Button type="button" size="sm" variant={engagement.liked ? "primary" : "secondary"} onClick={() => act("like")} disabled={busy === "like"} icon={Heart} aria-pressed={engagement.liked}>{engagement.liked ? "Liked" : "Like"}{engagement.likes ? ` · ${engagement.likes}` : ""}</Button>
            <Button type="button" size="sm" variant={engagement.bookmarked ? "primary" : "secondary"} onClick={() => act("bookmark")} disabled={busy === "bookmark"} icon={Bookmark} aria-pressed={engagement.bookmarked}>{engagement.bookmarked ? "Saved" : "Save"}</Button>
            <Button type="button" size="sm" variant="secondary" onClick={share} icon={shared ? Check : Share2}>{shared ? "Link copied" : "Share"}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={shareWhatsApp}>WhatsApp</Button>
            <Button type="button" size="sm" variant="ghost" icon={Flag} onClick={() => { if (requireAuth()) setReportOpen((value) => !value); }}>Report</Button>
            <span className="magazine-chrome"><Button type="button" size="sm" variant="ghost" icon={Maximize2} onClick={() => setFocus(true)}>Focus mode</Button></span>
            {creator.handle && <Link to={`/magazine/creators/${encodeURIComponent(creator.handle)}`} className="magazine-chrome ml-auto min-h-11 text-2xs font-bold text-magazine-forest">View creator</Link>}
          </div>
          {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
          {reportMessage && <p role="status" className="mt-3 rounded-xl bg-ok-soft p-3 text-sm text-ok">{reportMessage}</p>}
          {reportOpen && <section aria-labelledby="report-heading" className="mt-4 rounded-2xl border border-edge-1 bg-magazine-paper/70 p-4" data-testid="report-publication"><h2 id="report-heading" className="font-display text-xl font-semibold">Report this publication</h2><p className="mt-1 text-2xs text-ink-4">Reports go to the editorial desk. They are not public comments.</p><form onSubmit={submitReport} className="mt-3 space-y-3"><label className="block text-2xs font-bold text-ink-2">Reason<select value={reportReason} onChange={(event) => setReportReason(event.target.value)} className="mt-1 w-full rounded-xl border border-edge-2 bg-white p-2.5 text-sm font-normal">{[["copyright", "Copyright"], ["plagiarism", "Plagiarism"], ["defamation", "Defamation"], ["harassment", "Harassment"], ["hate_speech", "Hate speech"], ["impersonation", "Impersonation"], ["image_permission", "Image permission"], ["other", "Other"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="block text-2xs font-bold text-ink-2">Details<textarea value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} rows={3} maxLength={4000} className="mt-1 w-full rounded-xl border border-edge-2 p-3 text-sm font-normal" placeholder="Tell the editors what needs review" /></label>{reportError && <p role="alert" className="text-sm text-danger">{reportError}</p>}<Button type="submit" size="sm" disabled={busy === "report"}>Send report</Button></form></section>}

          <section aria-labelledby="creator-heading" className="magazine-chrome mt-7 rounded-3xl bg-magazine-paper/70 p-5">
            <div className="flex flex-wrap items-center gap-3"><Media src={creator.avatar_url || creator.logo_url} alt="" className="h-12 w-12 rounded-full object-cover" fallback={<span className="grid h-12 w-12 place-items-center rounded-full bg-magazine-forest font-display text-xl text-white">{(creator.name || "W")[0]}</span>} /><div className="min-w-0 flex-1"><p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-magazine-earth-ink">Contributor</p><h2 id="creator-heading" className="truncate font-display text-xl font-semibold">{creator.name || creator.handle}</h2><p className="text-2xs text-magazine-ink/80">@{creator.handle} · {creator.contributor_category || "contributor"}</p></div>{token && creator.handle && !ownCreator && <Button type="button" size="sm" variant="secondary" onClick={follow} disabled={busy === "follow"}>{item.creator?.following ? "Following" : "Follow creator"}</Button>}</div>
          </section>

          <section aria-labelledby="comments-heading" className="magazine-chrome mt-8">
            <h2 id="comments-heading" className="font-display text-2xl font-semibold">Reader comments <span className="text-base text-magazine-ink/80">· {engagement.comments || 0}</span></h2>
            {token ? <form onSubmit={addComment} className="mt-4 flex flex-col gap-2 sm:flex-row"><Input value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Add a thoughtful comment" aria-label="Your comment" maxLength={2000} wrapperClassName="flex-1" /><Button type="submit" disabled={!comment.trim() || busy === "comment"} icon={MessageCircle}>Post</Button></form> : <Link to="/auth" state={{ from: `/magazine/${slug}` }} className="mt-4 inline-flex min-h-11 text-sm font-bold text-magazine-forest">Sign in to join the conversation</Link>}
            {commentError && <p role="alert" className="mt-2 text-sm text-danger">{commentError}</p>}
            <div className="mt-4 space-y-3">{(item.comments || []).map((entry) => <div key={entry.id} className="rounded-2xl bg-magazine-paper/70 p-4"><p className="text-sm leading-relaxed">{entry.body}</p><p className="mt-2 text-2xs text-magazine-ink/80">@{entry.author?.handle} · {magazineDate(entry.created_at)}</p></div>)}{item.comments?.length === 0 && <p className="text-sm text-magazine-ink/80">No comments yet. Start a respectful conversation.</p>}</div>
          </section>

          <section aria-labelledby="related-heading" className="magazine-chrome mt-8 border-t border-magazine-forest/15 pt-6">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">Keep reading</p><h2 id="related-heading" className="mt-1 font-display text-2xl font-semibold">Related from this desk.</h2>
            {relatedError && <div role="alert" className="mt-3 text-sm text-danger"><p>{relatedError}</p><button type="button" onClick={() => setRelatedReload((value) => value + 1)} className="mt-1 min-h-11 font-bold underline">Try again</button></div>}
            {related === null && !relatedError && <p className="mt-3 text-2xs text-magazine-ink/80">Loading related stories…</p>}
            {related?.length > 0 && <div className="mt-4 grid gap-4 sm:grid-cols-3">{related.map((entry) => <MagazineCard key={entry.id || entry.slug} item={entry} />)}</div>}
            {related?.length === 0 && <p className="mt-3 text-sm text-magazine-ink/80">No related published stories yet.</p>}
          </section>
        </article>
      </main>
    </div>
  );
}

function RichText({ text, className = "" }) {
  const parts = String(text || "").split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter((part) => part !== "");
  return <p className={className}>{parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*") && part.endsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>;
    return part;
  })}</p>;
}

function PublicationBody({ item }) {
  if (item.format === "comic") return <ComicPanelReader item={item} />;
  if (item.format === "cartoon") {
    return <section aria-label="Cartoon" className="space-y-4">{(item.slides || []).filter((slide) => slide.media_url).map((slide, index) => <Media key={index} src={slide.media_url} alt={slide.heading || item.title} fit className="w-full rounded-3xl" fallback={<div className="rounded-3xl bg-magazine-lavender p-6 font-display text-2xl">{item.title}</div>} />)}{(item.slides || []).filter((slide) => slide.body || slide.heading).map((slide, index) => <div key={`caption-${index}`} className="rounded-2xl bg-magazine-paper/70 p-4"><h2 className="font-display text-xl font-semibold">{slide.heading}</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{slide.body}</p></div>)}</section>;
  }
  if (item.format === "photo_story" || item.format === "video_story") {
    return <section aria-label="Visual story" className="space-y-4">{(item.slides || []).map((slide, index) => <figure key={index} className="overflow-hidden rounded-3xl bg-magazine-paper/70">{slide.media_kind === "video" ? <video src={slide.media_url} controls playsInline preload="metadata" className="max-h-[70vh] w-full bg-black" /> : slide.media_url ? <Media src={slide.media_url} alt={slide.heading || item.title} fit className="w-full" fallback={<div className="p-6 font-display text-xl">{item.title}</div>} /> : null}{(slide.heading || slide.body) && <figcaption className="p-4"><h2 className="font-display text-xl font-semibold">{slide.heading}</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{slide.body}</p></figcaption>}</figure>)}</section>;
  }
  return <div className="magazine-reading-copy space-y-5">{(item.slides || []).filter((slide) => slide.kind !== "cover").map((slide, index) => <section key={index} className="rounded-2xl bg-magazine-paper/55 p-4 sm:p-5">{slide.heading && <h2 className="font-display text-2xl font-semibold leading-tight">{slide.heading}</h2>}{slide.body && <RichText text={slide.body} className="mt-3 whitespace-pre-wrap text-base leading-8 text-magazine-ink/85" />}{slide.bullets?.length > 0 && <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed">{slide.bullets.map((bullet, bulletIndex) => <li key={bulletIndex}>{bullet}</li>)}</ul>}{slide.media_url && <Media src={slide.media_url} alt={slide.heading || "Publication media"} fit className="mt-4 w-full rounded-2xl" />}{slide.cta_url && (slide.cta_url.startsWith("/") && !slide.cta_url.startsWith("//") ? <Link to={slide.cta_url} className="ds-cta-secondary mt-4 inline-flex !border-magazine-forest/30 !text-magazine-forest">{slide.cta_label || "Read next"}</Link> : slide.cta_url.startsWith("https://") ? <a href={slide.cta_url} target="_blank" rel="noreferrer" className="ds-cta-secondary mt-4 inline-flex !border-magazine-forest/30 !text-magazine-forest">{slide.cta_label || "Read next"}</a> : null)}</section>)}</div>;
}
