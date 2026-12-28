import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Eye, ImagePlus, Save, Send, Trash2 } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import Media from "@/components/ui/Media";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { apiError, editionsAPI, magazineAPI } from "@/lib/api";
import { ARTICLE_DEPARTMENT_KEYS, DEPARTMENT_BY_KEY, FORMAT_BY_KEY, MAGAZINE_FORMATS, departmentLabel, formatLabel, magazineHref, parseMagazineDate } from "@/lib/magazine";

const text = (value = "") => value.trim();
const id = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const bodyScenes = (value) => {
  const clean = text(value);
  if (!clean) return [];
  const scenes = [];
  const addStory = (body, heading = "") => {
    if (!body && !heading) return;
    const chunks = body ? Array.from({ length: Math.ceil(body.length / 1200) }, (_, index) => body.slice(index * 1200, (index + 1) * 1200)) : [""];
    chunks.forEach((chunk, index) => scenes.push({ kind: "story", heading: index === 0 ? heading : "", body: chunk }));
  };
  clean.split(/\n\s*\n/).forEach((block) => {
    const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
    if (lines.length && lines.every((line) => line.startsWith("- "))) {
      const bullets = lines.map((line) => line.slice(2).trim()).filter(Boolean);
      for (let index = 0; index < bullets.length; index += 6) {
        scenes.push({ kind: "list", bullets: bullets.slice(index, index + 6) });
      }
    } else if (lines[0]?.startsWith("## ")) {
      addStory(lines.slice(1).join("\n"), lines[0].slice(3).trim());
    } else addStory(block);
  });
  return scenes;
};
const localDateTime = (value) => {
  const date = parseMagazineDate(value);
  if (!date) return "";
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

/** A working publishing desk, not a static upload mock. */
export default function MagazinePublish() {
  const [params] = useSearchParams();
  const editId = params.get("edit") || "";
  const requestedFormat = params.get("format") || "article";
  const requestedDepartment = params.get("department") || "";
  const [format, setFormat] = useState(FORMAT_BY_KEY[requestedFormat] ? requestedFormat : "article");
  const [department, setDepartment] = useState(
    FORMAT_BY_KEY[requestedFormat]?.department === "article" || requestedFormat === "article"
      ? (ARTICLE_DEPARTMENT_KEYS.includes(requestedDepartment) ? requestedDepartment : "stories")
      : FORMAT_BY_KEY[requestedFormat]?.department || "stories",
  );
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [coverTone, setCoverTone] = useState("forest");
  const [tags, setTags] = useState("");
  const [attribution, setAttribution] = useState("");
  const [imagePermission, setImagePermission] = useState("not_applicable");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [pathway, setPathway] = useState("community");
  const [scheduledFor, setScheduledFor] = useState("");
  const [seriesId, setSeriesId] = useState(params.get("series") || "");
  const [panels, setPanels] = useState([]);
  const [gallery, setGallery] = useState([]);
  const [series, setSeries] = useState([]);
  const [mine, setMine] = useState([]);
  const [role, setRole] = useState(null);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(null);
  const bodyRef = useRef(null);

  const applyInline = (marker) => {
    const field = bodyRef.current;
    if (!field) return;
    const start = field.selectionStart ?? body.length;
    const end = field.selectionEnd ?? body.length;
    const selected = body.slice(start, end) || "text";
    const next = `${body.slice(0, start)}${marker}${selected}${marker}${body.slice(end)}`;
    setBody(next);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(start + marker.length, start + marker.length + selected.length);
    });
  };
  const insertBlock = (prefix) => setBody((current) => `${current}${current ? "\n\n" : ""}${prefix}`);

  useEffect(() => {
    let alive = true;
    magazineAPI.comics().then(({ data }) => { if (alive) setSeries(data.items || []); }).catch(() => {});
    magazineAPI.myRole().then(({ data }) => { if (alive) setRole(data); }).catch(() => {});
    magazineAPI.mine().then(({ data }) => {
      if (!alive) return;
      const items = data.items || [];
      setMine(items);
      if (!editId) return;
      const current = items.find((item) => item.id === editId);
      if (!current) { setError("That draft could not be found in your publications."); return; }
      const media = (current.slides || []).filter((slide) => slide.media_url).map((slide) => ({ id: id(), url: slide.media_url, kind: slide.media_kind || "image", heading: slide.heading || "", body: slide.body || "" }));
      setFormat(current.format || "article");
      setDepartment(current.department || FORMAT_BY_KEY[current.format]?.department || "stories");
      setTitle(current.title || "");
      setSummary(current.summary || "");
      setBody((current.slides || []).filter((slide) => slide.kind === "story").map((slide) => slide.body).filter(Boolean).join("\n\n"));
      setCoverUrl(current.cover_url || "");
      setCoverTone(current.cover_tone || "forest");
      setTags((current.tags || []).join(", "));
      setAttribution(current.attribution || "");
      setImagePermission(current.image_permission || "not_applicable");
      setRightsConfirmed(Boolean(current.rights_confirmed));
      setPathway(current.publication_path || "community");
      setScheduledFor(localDateTime(current.scheduled_for));
      setSeriesId(current.comic_series_id || "");
      if (current.format === "comic") setPanels(media); else setGallery(media);
    }).catch((err) => { if (alive) setError(apiError(err, "Your publishing desk could not be loaded.")); });
    return () => { alive = false; };
  }, [editId]);

  const editingPublication = editId ? mine.find((item) => item.id === editId) : null;
  const editingPublished = editingPublication?.status === "published";
  const pathwayLocked = Boolean(editId) && !role?.can_review;
  const workflow = editingPublication || saved;
  const reviewStatus = workflow?.review_status || (workflow?.status === "published" ? "published" : "not_submitted");
  const reviewStep = ["received", "in_review"].includes(reviewStatus) ? 1 : ["approved", "rejected", "published"].includes(reviewStatus) ? 2 : 0;
  const visual = ["comic", "cartoon", "photo_story", "video_story"].includes(format);
  const media = format === "comic" ? panels : gallery;
  const setMedia = (next) => format === "comic" ? setPanels(next) : setGallery(next);

  const upload = async (file, target) => {
    if (!file) return;
    setBusy("upload");
    setError("");
    try {
      const { data } = await editionsAPI.uploadMedia(file);
      if (target === "cover") setCoverUrl(data.url);
      else setMedia([...media, { id: id(), url: data.url, kind: data.kind || "image", heading: "", body: "" }]);
      setMessage(`${file.name} is ready to use.`);
    } catch (err) { setError(apiError(err, "That file could not be uploaded.")); }
    finally { setBusy(""); }
  };

  const updateMedia = (mediaId, field, value) => setMedia(media.map((item) => item.id === mediaId ? { ...item, [field]: value } : item));
  const moveMedia = (index, direction) => {
    const next = [...media];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setMedia(next);
  };

  const payload = useMemo(() => {
    const mediaSlides = media.filter((item) => item.url).map((item) => ({
      kind: "media", media_url: item.url, media_kind: item.kind || "image",
      heading: text(item.heading), body: text(item.body),
    }));
    // Every format can carry its own words. Visual formats use these as
    // captions/scenes; comics use them as text panels between uploaded art.
    const scenes = bodyScenes(body);
    return {
      format,
      department,
      title: text(title), summary: text(summary), body: text(body),
      cover_url: coverUrl || null, cover_tone: coverTone,
      tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
      attribution: text(attribution),
      image_permission: imagePermission,
      rights_confirmed: rightsConfirmed,
      slides: [{ kind: "cover", heading: text(title) }, ...scenes, ...mediaSlides],
      publication_path: pathway,
      scheduled_for: scheduledFor ? new Date(scheduledFor).toISOString() : null,
      comic_series_id: format === "comic" && seriesId ? seriesId : null,
    };
  }, [format, department, title, summary, body, coverUrl, coverTone, tags, attribution, imagePermission, rightsConfirmed, pathway, scheduledFor, seriesId, media]);

  const save = async (action) => {
    setError(""); setMessage(""); setBusy(action);
    try {
      const requiresReview = action === "submit" || (
        action === "publish" && ["editorial", "featured"].includes(pathway)
      );
      const bodyForServer = {
        ...payload,
        publication_path: action === "draft" && !editId ? "community" : pathway,
        publish: action === "publish" && !requiresReview,
        // A draft is not an armed release. Editing an existing record keeps
        // its schedule; creating a new draft does not schedule one.
        scheduled_for: action === "draft" ? null : payload.scheduled_for,
      };
      let result;
      if (editId) {
        const patch = {
          title: bodyForServer.title, summary: bodyForServer.summary,
          department: bodyForServer.department,
          ...(role?.can_review ? { publication_path: bodyForServer.publication_path } : {}),
          cover_url: bodyForServer.cover_url, cover_tone: bodyForServer.cover_tone,
          tags: bodyForServer.tags, slides: bodyForServer.slides,
          attribution: bodyForServer.attribution,
          image_permission: bodyForServer.image_permission,
          rights_confirmed: bodyForServer.rights_confirmed,
          scheduled_for: bodyForServer.scheduled_for,
        };
        result = (await magazineAPI.update(editId, patch)).data;
        if (action === "submit" || (action === "publish" && requiresReview)) {
          result = (await magazineAPI.submit(editId)).data;
        } else if (action === "publish") {
          result = (await magazineAPI.publish(editId)).data;
        }
      } else {
        result = (await magazineAPI.create(bodyForServer)).data;
      }
      setSaved(result);
      const reviewedAgain = result.status === "draft" && ["editorial", "featured"].includes(result.publication_path);
      let nextMessage;
      if (action === "draft") {
        nextMessage = "Draft saved. Nothing is public yet.";
      } else if (action === "save") {
        nextMessage = result.status === "published"
          ? "Changes saved. The published reader is up to date."
          : reviewedAgain
            ? "Changes saved. Editorial review is required before publication."
            : result.status === "draft"
              ? "Changes saved as a draft."
              : "Changes saved.";
      } else if (requiresReview) {
        nextMessage = "Submitted for editorial review.";
      } else if (result.status === "published") {
        nextMessage = "Published. Your reader link is ready.";
      } else if (result.scheduled_for) {
        nextMessage = "Saved for its scheduled publication.";
      } else {
        nextMessage = "Saved as a draft. Nothing is public yet.";
      }
      setMessage(nextMessage);
      const refreshed = await magazineAPI.mine();
      setMine(refreshed.data.items || []);
    } catch (err) { setError(apiError(err, "The publication could not be saved.")); }
    finally { setBusy(""); }
  };

  return (
    <div className="magazine-editorial mx-auto max-w-5xl px-4 py-6 sm:px-6" data-testid="magazine-publish">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><Link to="/magazine" className="text-2xs font-bold text-brand-700">← Wasta Magazine</Link><h1 className="mt-2 font-display text-3xl font-semibold">Publish with Wasta Magazine</h1><p className="mt-1 text-sm text-ink-3">Free to read. Free to publish. Your work stays yours.</p></div>
        <Button type="button" variant="secondary" icon={Eye} onClick={() => setPreview((value) => !value)}>{preview ? "Close preview" : "Preview"}</Button>
      </div>

      {error && <p role="alert" className="mt-4 rounded-xl bg-danger-soft p-3 text-sm text-danger">{error}</p>}
      {message && <p role="status" className="mt-4 rounded-xl bg-ok-soft p-3 text-sm text-ok">{message}</p>}
      {saved?.status === "published" && <p className="mt-3 text-sm"><Link to={magazineHref(saved.slug)} className="font-bold text-brand-700 underline">Open the published reader →</Link></p>}

      {preview && <section data-testid="publication-preview" className="mt-5 rounded-3xl border border-edge-1 bg-surface-1 p-5"><p className="text-micro font-bold uppercase tracking-[0.16em] text-ink-4">Preview · not published</p><h2 className="mt-2 font-display text-3xl font-semibold">{title || "Untitled publication"}</h2>{summary && <p className="mt-2 text-sm text-ink-3">{summary}</p>}{coverUrl && <Media src={coverUrl} alt="" className="mt-4 aspect-video w-full rounded-2xl object-cover" />}{body && <p className="mt-4 whitespace-pre-wrap text-sm leading-7">{body}</p>}{media.length > 0 && <div className="mt-4 grid gap-2 sm:grid-cols-2">{media.map((item, index) => <div key={item.id}><Media src={item.url} alt={`Preview panel ${index + 1}`} className="aspect-[4/3] w-full rounded-xl object-cover" /><p className="mt-1 text-2xs text-ink-4">Panel {index + 1}{item.heading ? ` · ${item.heading}` : ""}</p></div>)}</div>}</section>}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <section aria-labelledby="format-heading" className="rounded-2xl border border-edge-1 bg-surface-0 p-4">
            <h2 id="format-heading" className="text-sm font-extrabold">1 · Choose a publishing format</h2>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {MAGAZINE_FORMATS.map((item) => <button key={item.key} type="button" disabled={Boolean(editId)} onClick={() => { setFormat(item.key); setDepartment(item.department); setPreview(false); }} aria-pressed={format === item.key} className="rounded-xl border border-edge-2 p-3 text-left transition-colors aria-pressed:border-brand-600 aria-pressed:bg-brand-50 disabled:opacity-60"><span className="block text-xs font-bold">{item.label}</span><span className="mt-1 block text-2xs leading-snug text-ink-4">{item.hint}</span></button>)}
            </div>
            {format === "article" && <label className="mt-3 block text-2xs font-bold text-ink-2">Editorial department<select value={department} onChange={(event) => setDepartment(event.target.value)} className="mt-1 w-full rounded-xl border border-edge-2 bg-surface-0 p-2.5 text-sm font-normal">{ARTICLE_DEPARTMENT_KEYS.map((key) => <option key={key} value={key}>{DEPARTMENT_BY_KEY[key]?.name || key}</option>)}</select></label>}
            <p className="mt-3 text-2xs text-ink-4">Department: <strong>{departmentLabel(department)}</strong>{editId ? " · Format cannot change after publishing" : ""}</p>
          </section>

          <section aria-labelledby="words-heading" className="space-y-4 rounded-2xl border border-edge-1 bg-surface-0 p-4">
            <h2 id="words-heading" className="text-sm font-extrabold">2 · Tell the story</h2>
            <Input label="Title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="A clear, specific headline" maxLength={200} required />
            <label className="block text-2xs font-bold text-ink-2">Short introduction<textarea value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={400} rows={3} className="mt-1 w-full rounded-xl border border-edge-2 bg-surface-0 p-3 text-sm font-normal leading-relaxed text-ink-1" placeholder="One or two sentences for the cover and search preview" /></label>
            {["article", "satire", "opinion"].includes(format) && <div role="toolbar" aria-label="Article formatting" className="flex flex-wrap gap-1.5"><button type="button" onClick={() => applyInline("**")} className="rounded-lg border border-edge-2 px-2.5 py-1.5 text-2xs font-bold" aria-label="Bold">Bold</button><button type="button" onClick={() => applyInline("*")} className="rounded-lg border border-edge-2 px-2.5 py-1.5 text-2xs font-bold italic" aria-label="Italic">Italic</button><button type="button" onClick={() => insertBlock("## Heading")} className="rounded-lg border border-edge-2 px-2.5 py-1.5 text-2xs font-bold">Heading</button><button type="button" onClick={() => insertBlock("- Bullet")} className="rounded-lg border border-edge-2 px-2.5 py-1.5 text-2xs font-bold">Bullet list</button></div>}
            <label className="block text-2xs font-bold text-ink-2">Main content<textarea ref={bodyRef} value={body} onChange={(event) => setBody(event.target.value)} maxLength={20000} rows={9} className="mt-1 w-full rounded-xl border border-edge-2 bg-surface-0 p-3 text-sm font-normal leading-7 text-ink-1" placeholder={format === "satire" ? "Write the parody or commentary. It will be labelled as satire." : format === "opinion" ? "Share your perspective. It will be labelled as opinion." : "Write your article, caption or story. Long articles are divided into ordered scenes."} /></label>
            <Input label="Tags (comma separated)" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="business, Nairobi, innovation" />
            <Input label="Attribution or source credit" value={attribution} onChange={(event) => setAttribution(event.target.value)} maxLength={240} placeholder="Photographer, illustrator, publication or source" />
            <label className="block text-2xs font-bold text-ink-2">Image permission<select value={imagePermission} onChange={(event) => { const value = event.target.value; setImagePermission(value); if (value === "permission_pending") setRightsConfirmed(false); }} className="mt-1 w-full rounded-xl border border-edge-2 bg-surface-0 p-2.5 text-sm font-normal"><option value="not_applicable">No third-party image / not applicable</option><option value="creator_owned">Created by me</option><option value="licensed">Licensed for this publication</option><option value="uploaded">Uploaded through Wasta</option><option value="permission_pending">Permission pending</option></select></label>
            <label className="flex items-start gap-2 text-2xs font-semibold text-ink-2"><input type="checkbox" checked={rightsConfirmed} disabled={imagePermission === "permission_pending"} onChange={(event) => setRightsConfirmed(event.target.checked)} className="mt-0.5" /> I confirm that I have the rights and permission for the images in this publication.</label>
          </section>

          <section aria-labelledby="media-heading" className="space-y-4 rounded-2xl border border-edge-1 bg-surface-0 p-4">
            <div><h2 id="media-heading" className="text-sm font-extrabold">{format === "comic" ? "3 · Upload and arrange comic panels" : visual ? "3 · Add artwork and visual stories" : "3 · Add a cover photograph"}</h2><p className="mt-1 text-2xs text-ink-4">Files are validated and normalised by the existing secure uploader.</p></div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="ds-cta-secondary inline-flex cursor-pointer items-center gap-2"><ImagePlus size={15} /> {format === "comic" ? "Add a panel" : visual ? "Add media" : "Upload cover"}<input type="file" className="sr-only" accept={format === "video_story" ? "image/*,video/*" : "image/*"} disabled={busy === "upload"} onChange={(event) => { upload(event.target.files?.[0], visual ? "media" : "cover"); event.target.value = ""; }} /></label>
              {busy === "upload" && <span className="text-2xs text-ink-4">Uploading…</span>}
            </div>
            {!visual && <Input label="Or paste an uploaded cover URL" value={coverUrl} onChange={(event) => setCoverUrl(event.target.value)} placeholder="https://… or /static/…" />}
            {visual && <div className="space-y-3">{media.map((item, index) => <div key={item.id} className="rounded-2xl border border-edge-1 p-3"><div className="flex items-start gap-3"><Media src={item.url} alt={`Panel ${index + 1}`} className="h-20 w-20 shrink-0 rounded-xl object-cover" /><div className="min-w-0 flex-1"><p className="text-xs font-bold">Panel {index + 1}</p><Input label="Caption heading" value={item.heading} onChange={(event) => updateMedia(item.id, "heading", event.target.value)} maxLength={120} /><label className="mt-2 block text-2xs font-bold text-ink-2">Caption<textarea value={item.body} onChange={(event) => updateMedia(item.id, "body", event.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-edge-2 p-2 text-xs font-normal" /></label></div><div className="flex shrink-0 flex-col gap-1"><button type="button" aria-label={`Move panel ${index + 1} up`} disabled={index === 0} onClick={() => moveMedia(index, -1)} className="ds-tap-icon"><ArrowUp size={14} /></button><button type="button" aria-label={`Move panel ${index + 1} down`} disabled={index === media.length - 1} onClick={() => moveMedia(index, 1)} className="ds-tap-icon"><ArrowDown size={14} /></button><button type="button" aria-label={`Remove panel ${index + 1}`} onClick={() => setMedia(media.filter((entry) => entry.id !== item.id))} className="ds-tap-icon text-danger"><Trash2 size={14} /></button></div></div></div>)}{media.length === 0 && <p className="rounded-xl border border-dashed border-edge-2 p-4 text-sm text-ink-3">No media yet. {format === "comic" ? "Add panels in reading order; you can rearrange them before publishing." : "Add the artwork or photographs this publication needs."}</p>}</div>}
          </section>
        </div>

        <aside className="space-y-4">
          {workflow && <section className="rounded-2xl border border-edge-1 bg-surface-0 p-4" data-testid="studio-status">
            <h2 className="text-sm font-extrabold">Submission status</h2>
            <ol className="mt-3 space-y-2 text-2xs">
              <li className="flex items-center gap-2"><span className="grid h-5 w-5 place-items-center rounded-full bg-magazine-forest text-white">1</span><span className="font-bold">Draft saved</span></li>
              <li className={`flex items-center gap-2 ${reviewStep >= 1 ? "text-magazine-forest" : "text-ink-4"}`}><span className={`grid h-5 w-5 place-items-center rounded-full ${reviewStep >= 1 ? "bg-magazine-forest text-white" : "bg-surface-2"}`}>2</span><span>{reviewStep >= 1 ? "Submitted / in review" : "Not submitted for review"}</span></li>
              <li className={`flex items-center gap-2 ${reviewStep >= 2 ? "text-magazine-forest" : "text-ink-4"}`}><span className={`grid h-5 w-5 place-items-center rounded-full ${reviewStep >= 2 ? "bg-magazine-forest text-white" : "bg-surface-2"}`}>3</span><span>{reviewStatus === "rejected" ? "Returned with feedback" : reviewStatus === "published" || workflow.status === "published" ? "Published" : reviewStep >= 2 ? "Approved / ready" : "Awaiting editorial decision"}</span></li>
            </ol>
            <p className="mt-3 text-2xs capitalize text-ink-4">Current state: {String(reviewStatus).replaceAll("_", " ")}</p>
            {workflow.editorial_note && <div className="mt-3 rounded-xl bg-gold-50 p-3"><p className="text-micro font-bold uppercase tracking-[0.12em] text-gold-700">Private editorial feedback</p><p className="mt-1 whitespace-pre-wrap text-2xs leading-relaxed text-ink-2">{workflow.editorial_note}</p></div>}
          </section>}

          <section className="rounded-2xl border border-edge-1 bg-surface-0 p-4">
            <h2 className="text-sm font-extrabold">Before you publish</h2>
            <ul className="mt-3 list-disc space-y-2 pl-4 text-2xs leading-relaxed text-ink-3"><li>Use your own words and credit sources or collaborators.</li><li>Confirm image rights; pending permission blocks publication.</li><li>Comics need panels in reading order; video stories need a video.</li><li>Editorial submissions stay private until an editor approves them.</li></ul>
          </section>

          <section className="rounded-2xl border border-edge-1 bg-surface-0 p-4">
            <h2 className="text-sm font-extrabold">Publishing pathway</h2>
            <label className="mt-3 block text-2xs font-bold text-ink-2">Who reviews this?<select value={pathway} disabled={pathwayLocked} onChange={(event) => setPathway(event.target.value)} className="mt-1 w-full rounded-xl border border-edge-2 bg-surface-0 p-2.5 text-sm font-normal"><option value="community">Community · publish directly</option><option value="editorial">Editorial · submit for review</option>{role?.can_admin && <option value="featured">Featured · administrator only</option>}</select></label>
            <label className="mt-3 block text-2xs font-bold text-ink-2">Cover tone<select value={coverTone} onChange={(event) => setCoverTone(event.target.value)} className="mt-1 w-full rounded-xl border border-edge-2 bg-surface-0 p-2.5 text-sm font-normal">{["forest", "clay", "gold", "ink", "sage"].map((tone) => <option key={tone} value={tone}>{tone}</option>)}</select></label>
            {format === "comic" && <label className="mt-3 block text-2xs font-bold text-ink-2">Comic series (optional for a single comic)<select value={seriesId} onChange={(event) => setSeriesId(event.target.value)} className="mt-1 w-full rounded-xl border border-edge-2 bg-surface-0 p-2.5 text-sm font-normal"><option value="">Single comic</option>{series.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.episode_count} episodes</option>)}</select></label>}
            <label className="mt-3 block text-2xs font-bold text-ink-2">Schedule (optional)<input type="datetime-local" value={scheduledFor} onChange={(event) => setScheduledFor(event.target.value)} className="mt-1 w-full rounded-xl border border-edge-2 bg-surface-0 p-2.5 text-sm font-normal" /></label>
            <div className="mt-4 space-y-2">
              <Button type="button" variant="secondary" icon={Save} onClick={() => save(editId ? "save" : "draft")} disabled={Boolean(busy) || title.trim().length < 3}>{editId ? "Save changes" : "Save draft"}</Button>
              <Button type="button" icon={Send} onClick={() => save(pathway === "editorial" || pathway === "featured" ? "submit" : "publish")} disabled={Boolean(busy) || title.trim().length < 3}>{pathway === "editorial" || pathway === "featured" ? "Submit for review" : editingPublished ? "Publish changes" : "Publish"}</Button>
              {pathwayLocked && editingPublication?.publication_path === "community" && !editingPublished && <Button type="button" variant="secondary" icon={Send} onClick={() => save("submit")} disabled={Boolean(busy) || title.trim().length < 3}>Submit for review</Button>}
            </div>
            {pathwayLocked && <p className="mt-2 text-2xs leading-relaxed text-ink-4">Pathway changes require an editor. A community draft can still be submitted for review directly.</p>}
            <p className="mt-3 text-2xs leading-relaxed text-ink-4">Editorial submissions stay private until an editor approves them. Featuring is never granted by this form.</p>
          </section>

          <section className="rounded-2xl border border-edge-1 bg-surface-0 p-4"><h2 className="text-sm font-extrabold">Your publications</h2><p className="mt-1 text-2xs text-ink-4">Real status and engagement, never invented counters.</p><div className="mt-3 space-y-2">{mine.slice(0, 6).map((item) => <div key={item.id} className="rounded-xl bg-surface-1 p-3"><div className="flex items-center justify-between gap-2"><Link to={item.status === "published" ? magazineHref(item.slug) : `/magazine/publish?edit=${item.id}`} className="truncate text-xs font-bold text-brand-700">{item.title}</Link><span className="shrink-0 text-2xs capitalize text-ink-4">{item.status}</span></div><p className="mt-1 text-2xs text-ink-4">{formatLabel(item.format)} · {item.opens || 0} opens · {item.taps || 0} taps</p></div>)}{mine.length === 0 && <p className="text-sm text-ink-3">Your drafts and published work will appear here.</p>}</div></section>
        </aside>
      </div>
    </div>
  );
}
