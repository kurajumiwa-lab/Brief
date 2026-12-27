import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Bookmark, Check, Flag, Heart, MessageCircle, Share2 } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import Media from "@/components/ui/Media";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, magazineAPI } from "@/lib/api";
import { departmentLabel, formatLabel, isSatire, magazineDate } from "@/lib/magazine";
import { useAuthStore } from "@/stores/authStore";

/** A real publication reader. Text is rendered as text, never injected HTML. */
export default function MagazineReader() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const token = useAuthStore((state) => state.token);
  const vendor = useAuthStore((state) => state.vendor);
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

  useEffect(() => {
    let alive = true;
    setItem(null);
    setError("");
    magazineAPI.read(slug).then(({ data }) => { if (alive) setItem(data); })
      .catch((err) => { if (alive) setError(apiError(err, "This publication could not be opened.")); });
    return () => { alive = false; };
  }, [slug]);

  const shareUrl = useMemo(() => `${window.location.origin}/magazine/${slug}`, [slug]);

  useEffect(() => {
    if (!item) return;
    document.title = `${item.title} · Wasta Magazine`;
    const description = item.summary || "Wasta Magazine — Ideas. Stories. Laughter. Perspectives.";
    const setMeta = (property, content, attribute = "property") => {
      let meta = document.head.querySelector(`meta[${attribute}="${property}"]`);
      if (!meta) {
        meta = document.createElement("meta");
        meta.setAttribute(attribute, property);
        document.head.appendChild(meta);
      }
      meta.setAttribute("content", content || "");
    };
    setMeta("og:title", item.title);
    setMeta("og:description", description);
    setMeta("og:image", item.cover_url || "");
    setMeta("og:url", shareUrl);
    setMeta("twitter:card", "summary_large_image", "name");
  }, [item, shareUrl]);

  if (error) {
    return <div className="min-h-screen bg-magazine-cream"><MagazineMasthead compact /><main className="mx-auto max-w-2xl px-4 py-16"><p role="alert" className="rounded-2xl bg-white p-5 text-sm text-danger">{error}</p><Link to="/magazine" className="ds-cta mt-5 !bg-magazine-forest">Back to the magazine</Link></main></div>;
  }
  if (!item) return <div className="min-h-screen bg-magazine-cream"><MagazineMasthead compact /><div className="py-20"><PageSpinner label="Opening the publication…" /></div></div>;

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
    setBusy(kind);
    setError("");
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
      else {
        await navigator.clipboard.writeText(`${text} ${shareUrl}`);
        setShared(true);
        setTimeout(() => setShared(false), 2500);
      }
    } catch (err) {
      if (err?.name !== "AbortError") setError("Sharing is not available in this browser. You can copy the address from your browser.");
    }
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
    setBusy("comment");
    setCommentError("");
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

  return (
    <div className="min-h-screen bg-magazine-cream pb-20 text-magazine-charcoal" data-testid="magazine-reader" data-format={item.format}>
      <MagazineMasthead compact />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026") }} />
      <main className="mx-auto max-w-4xl px-4 sm:px-6">
        <Link to={item.department ? `/magazine/department/${item.department}` : "/magazine"} className="mt-5 inline-flex items-center gap-1 text-2xs font-bold text-magazine-forest"><ArrowLeft size={13} /> Back to {departmentLabel(item.department)}</Link>
        <article className="mt-4">
          <header>
            <div className="flex flex-wrap items-center gap-2 text-[0.62rem] font-bold uppercase tracking-[0.16em]">
              <span className="text-magazine-terracotta">{formatLabel(item.format)}</span>
              <span>·</span><span>{departmentLabel(item.department)}</span>
              {isSatire(item) && <span className="rounded-full bg-magazine-terracotta px-2 py-1 text-white">Satire · parody</span>}
              {item.format === "opinion" && <span className="rounded-full bg-magazine-cobalt px-2 py-1 text-white">Opinion</span>}
            </div>
            {isSatire(item) && <p className="mt-3 rounded-xl border border-magazine-terracotta/30 bg-magazine-terracotta/10 p-3 text-xs font-semibold text-magazine-terracotta">Satire and parody — this is commentary, not factual reporting.</p>}
            {item.format === "opinion" && <p className="mt-3 rounded-xl border border-magazine-cobalt/20 bg-magazine-cobalt/10 p-3 text-xs font-semibold text-magazine-cobalt">Opinion — this is the contributor&apos;s viewpoint, not a news report.</p>}
            <h1 className="mt-3 font-display text-4xl font-semibold leading-[1.05] sm:text-5xl">{item.title}</h1>
            {item.summary && <p className="mt-4 text-base leading-relaxed text-magazine-charcoal/70">{item.summary}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-2xs text-magazine-charcoal/60">
              <Link to={`/magazine/creators/${creator.handle}`} className="font-bold text-magazine-forest">By {creator.name || creator.handle}</Link>
              {item.published_at && <span>{magazineDate(item.published_at)}</span>}
              {item.format === "comic" && item.episode_number && <span>Episode {item.episode_number}</span>}
            </div>
            {item.attribution && <p className="mt-3 text-2xs text-magazine-charcoal/60">Attribution: {item.attribution}</p>}
          </header>

          {item.cover_url && item.format !== "comic" && (
            <Media src={item.cover_url} alt={item.title} className="mt-6 aspect-[16/9] w-full rounded-3xl object-cover" fallback={<div className="mt-6 flex aspect-[16/9] w-full items-end rounded-3xl bg-magazine-forest p-6 font-display text-3xl text-white">{item.title}</div>} />
          )}

          <div className="mt-6">
            <PublicationBody item={item} />
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-2 border-y border-magazine-forest/15 py-4">
            <Button type="button" size="sm" variant={engagement.liked ? "primary" : "secondary"} onClick={() => act("like")} disabled={busy === "like"} icon={Heart} aria-pressed={engagement.liked}>
              {engagement.liked ? "Liked" : "Like"}{engagement.likes ? ` · ${engagement.likes}` : ""}
            </Button>
            <Button type="button" size="sm" variant={engagement.bookmarked ? "primary" : "secondary"} onClick={() => act("bookmark")} disabled={busy === "bookmark"} icon={Bookmark} aria-pressed={engagement.bookmarked}>
              {engagement.bookmarked ? "Saved" : "Save"}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={share} icon={shared ? Check : Share2}>{shared ? "Link copied" : "Share"}</Button>
            <Button type="button" size="sm" variant="ghost" icon={Flag} onClick={() => { if (requireAuth()) setReportOpen((value) => !value); }}>Report</Button>
            {creator.handle && <Link to={`/magazine/creators/${creator.handle}`} className="ml-auto text-2xs font-bold text-magazine-forest">View creator</Link>}
          </div>
          {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
          {reportMessage && <p role="status" className="mt-3 rounded-xl bg-ok-soft p-3 text-sm text-ok">{reportMessage}</p>}
          {reportOpen && <section aria-labelledby="report-heading" className="mt-4 rounded-2xl border border-edge-1 bg-white/60 p-4" data-testid="report-publication"><h2 id="report-heading" className="font-display text-xl font-semibold">Report this publication</h2><p className="mt-1 text-2xs text-ink-4">Reports go to the editorial desk. They are not public comments.</p><form onSubmit={submitReport} className="mt-3 space-y-3"><label className="block text-2xs font-bold text-ink-2">Reason<select value={reportReason} onChange={(event) => setReportReason(event.target.value)} className="mt-1 w-full rounded-xl border border-edge-2 bg-white p-2.5 text-sm font-normal">{[["copyright", "Copyright"], ["plagiarism", "Plagiarism"], ["defamation", "Defamation"], ["harassment", "Harassment"], ["hate_speech", "Hate speech"], ["impersonation", "Impersonation"], ["image_permission", "Image permission"], ["other", "Other"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="block text-2xs font-bold text-ink-2">Details<textarea value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} rows={3} maxLength={4000} className="mt-1 w-full rounded-xl border border-edge-2 p-3 text-sm font-normal" placeholder="Tell the editors what needs review" /></label>{reportError && <p role="alert" className="text-sm text-danger">{reportError}</p>}<Button type="submit" size="sm" disabled={busy === "report"}>Send report</Button></form></section>}

          <section aria-labelledby="creator-heading" className="mt-7 rounded-3xl bg-white/60 p-5">
            <div className="flex flex-wrap items-center gap-3">
              <Media src={creator.avatar_url || creator.logo_url} alt="" className="h-12 w-12 rounded-full object-cover" fallback={<span className="grid h-12 w-12 place-items-center rounded-full bg-magazine-forest font-display text-xl text-white">{(creator.name || "W")[0]}</span>} />
              <div className="min-w-0 flex-1"><p className="text-[0.62rem] font-bold uppercase tracking-[0.16em] text-magazine-terracotta">Contributor</p><h2 id="creator-heading" className="truncate font-display text-xl font-semibold">{creator.name || creator.handle}</h2><p className="text-2xs text-magazine-charcoal/60">@{creator.handle} · {creator.contributor_category || "contributor"}</p></div>
              {token && creator.handle && !ownCreator && <Button type="button" size="sm" variant="secondary" onClick={follow} disabled={busy === "follow"}>{item.creator?.following ? "Following" : "Follow creator"}</Button>}
            </div>
          </section>

          <section aria-labelledby="comments-heading" className="mt-8">
            <h2 id="comments-heading" className="font-display text-2xl font-semibold">Reader comments <span className="text-base text-magazine-charcoal/50">· {engagement.comments || 0}</span></h2>
            {token ? <form onSubmit={addComment} className="mt-4 flex flex-col gap-2 sm:flex-row"><Input value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Add a thoughtful comment" aria-label="Your comment" maxLength={2000} wrapperClassName="flex-1" /><Button type="submit" disabled={!comment.trim() || busy === "comment"} icon={MessageCircle}>Post</Button></form> : <Link to="/auth" state={{ from: `/magazine/${slug}` }} className="mt-4 inline-flex text-sm font-bold text-magazine-forest">Sign in to join the conversation</Link>}
            {commentError && <p role="alert" className="mt-2 text-sm text-danger">{commentError}</p>}
            <div className="mt-4 space-y-3">
              {(item.comments || []).map((entry) => <div key={entry.id} className="rounded-2xl bg-white/60 p-4"><p className="text-sm leading-relaxed">{entry.body}</p><p className="mt-2 text-2xs text-magazine-charcoal/50">@{entry.author?.handle} · {magazineDate(entry.created_at)}</p></div>)}
              {item.comments?.length === 0 && <p className="text-sm text-magazine-charcoal/60">No comments yet. Start a respectful conversation.</p>}
            </div>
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
  const slides = item.slides || [];
  if (item.format === "comic") {
    return <section aria-label="Comic panels" className="space-y-3">{slides.map((slide, index) => <ComicPanel key={index} slide={slide} index={index} />)}</section>;
  }
  if (item.format === "cartoon") {
    return <section aria-label="Cartoon" className="space-y-4">{slides.filter((slide) => slide.media_url).map((slide, index) => <Media key={index} src={slide.media_url} alt={slide.heading || item.title} fit className="w-full rounded-3xl" fallback={<div className="rounded-3xl bg-magazine-lavender p-6 font-display text-2xl">{item.title}</div>} />)}{slides.filter((slide) => slide.body || slide.heading).map((slide, index) => <div key={`caption-${index}`} className="rounded-2xl bg-white/60 p-4"><h2 className="font-display text-xl font-semibold">{slide.heading}</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{slide.body}</p></div>)}</section>;
  }
  if (item.format === "photo_story" || item.format === "video_story") {
    return <section aria-label="Visual story" className="space-y-4">{slides.map((slide, index) => <figure key={index} className="overflow-hidden rounded-3xl bg-white/60">{slide.media_kind === "video" ? <video src={slide.media_url} controls playsInline preload="metadata" className="max-h-[70vh] w-full bg-black" /> : slide.media_url ? <Media src={slide.media_url} alt={slide.heading || item.title} fit className="w-full" fallback={<div className="p-6 font-display text-xl">{item.title}</div>} /> : null}{(slide.heading || slide.body) && <figcaption className="p-4"><h2 className="font-display text-xl font-semibold">{slide.heading}</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{slide.body}</p></figcaption>}</figure>)}</section>;
  }
  return <div className="space-y-5">{slides.filter((slide) => slide.kind !== "cover").map((slide, index) => <section key={index} className="rounded-2xl bg-white/55 p-4 sm:p-5">{slide.heading && <h2 className="font-display text-2xl font-semibold leading-tight">{slide.heading}</h2>}{slide.body && <RichText text={slide.body} className="mt-3 whitespace-pre-wrap text-base leading-8 text-magazine-charcoal/85" />}{slide.bullets?.length > 0 && <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed">{slide.bullets.map((bullet, bulletIndex) => <li key={bulletIndex}>{bullet}</li>)}</ul>}{slide.media_url && <Media src={slide.media_url} alt={slide.heading || "Publication media"} fit className="mt-4 w-full rounded-2xl" />}{slide.cta_url && (slide.cta_url.startsWith("/") && !slide.cta_url.startsWith("//") ? <Link to={slide.cta_url} className="ds-cta-secondary mt-4 inline-flex !border-magazine-forest/30 !text-magazine-forest">{slide.cta_label || "Read next"}</Link> : slide.cta_url.startsWith("https://") ? <a href={slide.cta_url} target="_blank" rel="noreferrer" className="ds-cta-secondary mt-4 inline-flex !border-magazine-forest/30 !text-magazine-forest">{slide.cta_label || "Read next"}</a> : null)}</section>)}</div>;
}

function ComicPanel({ slide, index }) {
  return <figure className="overflow-hidden rounded-2xl border border-magazine-forest/15 bg-white/60"><div className="flex items-center justify-between px-3 py-2 text-[0.62rem] font-bold uppercase tracking-[0.14em] text-magazine-charcoal/50"><span>Panel {index + 1}</span><span>Wasta Comics</span></div>{slide.media_url ? <Media src={slide.media_url} alt={slide.heading || `Comic panel ${index + 1}`} fit className="w-full" fallback={<div className="grid aspect-[4/3] place-items-center bg-magazine-gold p-5 font-display text-xl">Panel {index + 1}</div>} /> : <div className="p-5">{slide.heading && <h2 className="font-display text-xl font-semibold">{slide.heading}</h2>}<p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{slide.body}</p></div>}{(slide.heading && slide.media_url) && <figcaption className="p-3 text-sm font-semibold">{slide.heading}</figcaption>}</figure>;
}
