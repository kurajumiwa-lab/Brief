import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Film, Image as ImageIcon,
  Loader2, Mic, Plus, Trash2,
} from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import EditionViewer from "@/components/editions/EditionViewer";
import EditionCover from "@/components/editions/EditionCover";
import { PageSpinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toast";
import { apiError, editionsAPI } from "@/lib/api";
import {
  blankSlide, blankSlides, CATEGORY_BY_KEY, categoryLabel, PUBLICATIONS, SLIDE_KINDS,
  slideIsEmpty, themeFor, TONE_KEYS, wireSlides,
} from "@/lib/editions";
import { useAuthStore } from "@/stores/authStore";

/**
 * CREATE AN EDITION — upload, choose a template, add content, preview, publish.
 *
 * Four steps, one decision each, and nothing that looks like a back office:
 *
 *   1. **Template.** What are you publishing? The answer decides everything
 *      else — what the edition attaches to, which slides it starts with, and
 *      what the last slide asks a reader to do.
 *   2. **Attach.** Which event, table, page, service or group is it about?
 *      The picker only offers what this person actually owns, and the facts
 *      come from the record itself. A story skips this step; a sponsored
 *      edition names its destination instead.
 *   3. **Write.** The title, the cover, and one card per slide — each with the
 *      one line of guidance its template gives. A slide can be reordered,
 *      removed or added; the cover cannot be removed.
 *   4. **Preview.** The real viewer, with the real button. Publishing from
 *      here is the same thing a reader will see.
 *
 * Saving is always allowed once there is a title: a half-written edition is a
 * draft, which is a normal state. Publishing has a floor — every slide carries
 * something, and the attached record is still yours — and says which slide is
 * empty rather than refusing in general terms.
 */

const SUBJECT_LISTS = { event: "events", co_buy: "co_buys", seller: "seller", service: "services", group: "groups" };
const NOTHING_TO_ATTACH = {
  event: { to: "/events", label: "Create an event" },
  co_buy: { to: "/street", label: "Open a co-buy table" },
  service: { to: "/tools", label: "Add a service" },
  group: { to: "/groups", label: "Create a group" },
};
const MAX_SLIDES = 12;

export default function EditionComposerPage() {
  const { slug } = useParams();
  const editing = Boolean(slug);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const vendor = useAuthStore((s) => s.vendor);

  const [catalogue, setCatalogue] = useState(null);
  const [subjects, setSubjects] = useState(null);
  const [editionId, setEditionId] = useState("");
  const [status, setStatus] = useState("draft");
  const [templateKey, setTemplateKey] = useState(params.get("template") || "");
  const [subjectId, setSubjectId] = useState("");
  const [destinationUrl, setDestinationUrl] = useState("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [tone, setTone] = useState("forest");
  const [section, setSection] = useState("");
  const [slides, setSlides] = useState([]);
  const [step, setStep] = useState("template");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [uploading, setUploading] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  const template = useMemo(
    () => (catalogue || []).find((item) => item.key === templateKey) || null,
    [catalogue, templateKey]
  );
  const kind = template?.subject_kind || "";
  const needsSubject = Boolean(SUBJECT_LISTS[kind]);
  const options = needsSubject ? subjects?.[SUBJECT_LISTS[kind]] || [] : [];
  const chosen = options.find((item) => item.id === subjectId) || null;

  // The catalogue, what I may attach, and — when editing — the edition itself.
  useEffect(() => {
    let live = true;
    Promise.all([editionsAPI.templates(), editionsAPI.subjects()])
      .then(async ([catalog, mine]) => {
        if (!live) return;
        const templates = catalog.data?.templates || [];
        setCatalogue(templates);
        setSubjects(mine.data || {});
        if (!slug) {
          const wanted = templates.find((item) => item.key === params.get("template"));
          if (wanted) {
            setTemplateKey(wanted.key);
            setSlides(blankSlides(wanted));
            setStep(wanted.subject_kind === "story" ? "write" : "attach");
          }
          return;
        }
        const { data } = await editionsAPI.read(slug);
        if (!live) return;
        const found = templates.find((item) => item.key === data.template);
        setEditionId(data.id);
        setStatus(data.status);
        setTemplateKey(found?.key || data.template);
        setTitle(data.title);
        setSummary(data.summary || "");
        setCoverUrl(data.cover_url || "");
        setTone(data.cover_tone || "forest");
        setSection(data.section || "");
        setDestinationUrl(data.destination_url || "");
        setSubjectId(data.subject?.id || "");
        setSlides(hydrateSlides(data, mine.data || {}));
        setStep("write");
      })
      .catch((err) => { if (live) setError(apiError(err, "The composer could not be opened.")); });
    return () => { live = false; };
  }, [slug, params]);

  const steps = useMemo(() => {
    const list = [{ key: "template", label: "Template" }];
    if (needsSubject) list.push({ key: "attach", label: "Attach" });
    if (kind === "sponsored") list.push({ key: "attach", label: "Destination" });
    list.push({ key: "write", label: "Write" }, { key: "preview", label: "Preview" });
    return list;
  }, [kind, needsSubject]);

  const pickTemplate = (item) => {
    setTemplateKey(item.key);
    setSlides(blankSlides(item));
    setSubjectId("");
    setError("");
    // A seller edition is always about yourself, and there is only one of you.
    if (item.subject_kind === "seller" && subjects?.seller?.[0]) setSubjectId(subjects.seller[0].id);
  };

  const next = () => {
    setError("");
    if (step === "template") {
      if (!template) { setError("Choose a template to continue."); return; }
      setStep(needsSubject || kind === "sponsored" ? "attach" : "write");
    } else if (step === "attach") {
      if (needsSubject && !subjectId) { setError(`Choose the ${categoryLabel(kind).toLowerCase()} this edition is about.`); return; }
      if (kind === "sponsored" && !destinationUrl.trim()) { setError("Add the link the button should open."); return; }
      setStep("write");
    } else if (step === "write") {
      setStep("preview");
    }
  };
  const back = () => {
    setError("");
    const order = steps.map((item) => item.key);
    const at = order.indexOf(step);
    if (at > 0) setStep(order[at - 1]);
  };

  const updateSlide = (index, patch) =>
    setSlides((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const moveSlide = (index, delta) =>
    setSlides((rows) => {
      const to = index + delta;
      if (to < 0 || to >= rows.length) return rows;
      const copy = [...rows];
      [copy[index], copy[to]] = [copy[to], copy[index]];
      return copy;
    });
  const removeSlide = (index) => setSlides((rows) => rows.filter((_, i) => i !== index));
  const addSlide = (slideKind) =>
    setSlides((rows) => [...rows, blankSlide(slideKind, SLIDE_KINDS.find((k) => k.key === slideKind)?.hint || "")]);

  async function upload(file, apply, key) {
    if (!file) return;
    setUploading(key);
    try {
      const { data } = await editionsAPI.uploadMedia(file);
      apply(data);
    } catch (err) {
      toast.error(apiError(err, "That file could not be uploaded."));
    } finally {
      setUploading("");
    }
  }

  /** What is still missing. `publishing` asks for everything; a draft only for a title. */
  function problem(publishing) {
    if (!template) return "Choose a template.";
    if (!title.trim() || title.trim().length < 3) return "Give the edition a title.";
    if (!publishing) return "";
    if (needsSubject && !subjectId) return `Choose the ${categoryLabel(kind).toLowerCase()} this edition is about.`;
    if (kind === "sponsored" && !/^https:\/\//.test(destinationUrl.trim())) {
      return "The destination must be an https:// link.";
    }
    if (slides.length < 2) return "An edition needs at least two slides.";
    const empty = slides.findIndex((slide) => slideIsEmpty(slide));
    if (empty >= 0) {
      return slides[empty].kind === "action"
        ? `Slide ${empty + 1} is empty — give it a heading, or a button with a label and a link.`
        : `Slide ${empty + 1} is empty — add a heading, some words, a list or a file.`;
    }
    return "";
  }

  async function save(publishing) {
    const found = problem(publishing);
    if (found) { setError(found); return; }
    setError("");
    setBusy(publishing ? "publish" : "draft");
    try {
      const body = {
        title: title.trim(),
        summary,
        cover_url: coverUrl || null,
        cover_tone: tone,
        section: section || null,
        destination_url: kind === "sponsored" ? destinationUrl.trim() : null,
        slides: wireSlides(slides),
      };
      let saved;
      if (editionId) {
        saved = (await editionsAPI.update(editionId, body)).data;
      } else {
        saved = (await editionsAPI.create({
          ...body, template: templateKey, subject_id: needsSubject ? subjectId : null, publish: false,
        })).data;
      }
      if (publishing) saved = (await editionsAPI.publish(saved.id)).data;
      toast.success(publishing ? "Published." : "Saved.");
      navigate(publishing ? `/editions/${saved.slug}` : "/editions");
    } catch (err) {
      setError(apiError(err, "This edition could not be saved."));
    } finally {
      setBusy("");
    }
  }

  async function unpublish() {
    setBusy("unpublish");
    try {
      const { data } = await editionsAPI.unpublish(editionId);
      setStatus(data.status);
      toast.success("Back to a draft. Only you can see it now.");
    } catch (err) {
      toast.error(apiError(err, "This edition could not be unpublished."));
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    setBusy("remove");
    try {
      await editionsAPI.remove(editionId);
      toast.success("Removed.");
      navigate("/editions");
    } catch (err) {
      toast.error(apiError(err, "This edition could not be removed."));
    } finally {
      setBusy("");
    }
  }

  const preview = useMemo(() => ({
    title: title || "Untitled edition",
    summary,
    category: kind || "story",
    cover_tone: tone,
    publisher: { name: vendor?.business_name || "" },
    subject: kind === "sponsored"
      ? { kind: "sponsored", title: title, facts: [], url: destinationUrl.trim() || null, cta: "Visit the partner", state: "live" }
      : chosen,
    slides: resolveCalls(wireSlides(slides), chosen, destinationUrl),
  }), [title, summary, kind, tone, vendor, destinationUrl, chosen, slides]);

  if (!catalogue) {
    return error
      ? <p role="alert" className="p-6 text-sm text-danger">{error}</p>
      : <PageSpinner label="Opening the composer…" />;
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-4">
      <div className="flex items-center justify-between gap-3">
        <Link to="/editions" className="ds-action">
          <ArrowLeft size={14} aria-hidden="true" /> Editions
        </Link>
        {editing && <span className="ds-meta">{status === "published" ? "Published" : status === "removed" ? "Removed" : "Draft"}</span>}
      </div>

      <header className="mt-3">
        <p className="ds-eyebrow">Wasta Editions</p>
        <h1 className="ds-display mt-1">{editing ? "Edit your edition" : "Publish an edition"}</h1>
      </header>

      <ol className="mt-4 flex flex-wrap gap-2" aria-label="Steps">
        {steps.map((item, i) => (
          <li key={item.key}>
            <button
              type="button"
              onClick={() => setStep(item.key)}
              aria-current={step === item.key ? "step" : undefined}
              className={`ds-focus min-h-9 rounded-full px-3 text-2xs font-bold transition-colors ${
                step === item.key
                  ? "bg-brand-600 text-white"
                  : "border border-edge-2 text-ink-3 hover:bg-surface-2"
              }`}
            >
              {i + 1} · {item.label}
            </button>
          </li>
        ))}
      </ol>

      {error && <p role="alert" className="mt-4 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

      {step === "template" && (
        <TemplateStep
          templates={catalogue}
          selected={templateKey}
          locked={editing}
          onPick={pickTemplate}
        />
      )}

      {step === "attach" && (
        <AttachStep
          kind={kind}
          options={options}
          subjectId={subjectId}
          onSubject={setSubjectId}
          destinationUrl={destinationUrl}
          onDestination={setDestinationUrl}
          locked={editing}
        />
      )}

      {step === "write" && (
        <WriteStep
          title={title}
          onTitle={setTitle}
          summary={summary}
          onSummary={setSummary}
          coverUrl={coverUrl}
          onCover={(url) => setCoverUrl(url)}
          tone={tone}
          onTone={setTone}
          section={section}
          onSection={setSection}
          slides={slides}
          onSlide={updateSlide}
          onMove={moveSlide}
          onRemove={removeSlide}
          onAdd={addSlide}
          uploading={uploading}
          onUpload={upload}
          subject={chosen}
          destinationUrl={destinationUrl}
          kind={kind}
        />
      )}

      {step === "preview" && (
        <section className="mt-6" aria-labelledby="preview-heading">
          <h2 id="preview-heading" className="ds-title">This is what a reader will see</h2>
          <p className="ds-meta mt-1">Swipe or use the arrows. The button on the last slide opens the record this edition is about.</p>
          <div className="mx-auto mt-4 h-[68vh] max-w-sm overflow-hidden rounded-3xl border border-edge-2 shadow-md">
            <EditionViewer edition={preview} />
          </div>
          {editing && (
            <div className="mt-6 flex flex-wrap items-center gap-2">
              {status === "published" && (
                <Button variant="secondary" loading={busy === "unpublish"} onClick={unpublish}>
                  Unpublish
                </Button>
              )}
              {confirmRemove ? (
                <>
                  <Button variant="danger" loading={busy === "remove"} onClick={remove}>Confirm remove</Button>
                  <Button variant="ghost" onClick={() => setConfirmRemove(false)}>Keep it</Button>
                </>
              ) : (
                <Button variant="dangerGhost" onClick={() => setConfirmRemove(true)}>Remove this edition</Button>
              )}
            </div>
          )}
        </section>
      )}

      {/* Above the phone tab bar (64px plus the device's own inset), flush to
          the bottom of the window on a desktop where there is no tab bar. */}
      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t border-edge-1 bg-surface-0/95 backdrop-blur lg:bottom-0">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-3">
          <Button variant="ghost" onClick={back} disabled={step === steps[0].key} icon={ArrowLeft}>
            Back
          </Button>
          <div className="flex items-center gap-2">
            {(step === "write" || step === "preview") && (
              <Button
                variant="secondary"
                loading={busy === "draft"}
                disabled={Boolean(busy)}
                onClick={() => save(false)}
              >
                {editing ? "Save changes" : "Save draft"}
              </Button>
            )}
            {step === "preview" ? (
              <Button loading={busy === "publish"} disabled={Boolean(busy)} onClick={() => save(true)}>
                {status === "published" ? "Update" : "Publish"}
              </Button>
            ) : (
              <Button onClick={next} iconRight={ArrowRight}>
                {step === "write" ? "Preview" : "Next"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** An edition's stored slides as editable ones. A button the server filled in
 *  from the attached record is left blank, so it keeps following that record. */
function hydrateSlides(edition, subjects) {
  const list = Object.values(SUBJECT_LISTS).flatMap((key) => subjects[key] || []);
  const subject = list.find((item) => item.id === edition.subject?.id) || edition.subject;
  return (edition.slides || []).map((slide) => {
    const row = blankSlide(slide.kind);
    for (const key of ["heading", "body", "media_url", "media_kind", "cta_label", "cta_url", "note"]) {
      row[key] = slide[key] || (key === "media_kind" ? null : "");
    }
    row.bullets = slide.bullets || [];
    const automatic = slide.kind === "action" && subject
      && slide.cta_url === subject.url && (!slide.cta_label || slide.cta_label === subject.cta);
    if (automatic) { row.cta_url = ""; row.cta_label = ""; }
    return row;
  });
}

/** The preview shows the same button the server will: the record's own. */
function resolveCalls(slides, subject, destinationUrl) {
  return slides.map((slide) => {
    if (slide.kind !== "action") return slide;
    const copy = { ...slide };
    if (!copy.cta_url) {
      copy.cta_url = subject?.url || (destinationUrl.trim() || "");
    }
    if (!copy.cta_label && subject?.cta) copy.cta_label = subject.cta;
    return copy;
  });
}

function TemplateStep({ templates, selected, locked, onPick }) {
  return (
    <section className="mt-6" aria-labelledby="template-heading">
      <h2 id="template-heading" className="ds-title">What are you publishing?</h2>
      <p className="ds-meta mt-1">The template decides what the edition attaches to, and which slides it starts with.</p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {templates.map((item) => {
          const Icon = CATEGORY_BY_KEY[item.subject_kind]?.icon;
          const active = item.key === selected;
          return (
            <li key={item.key}>
              <button
                type="button"
                aria-pressed={active}
                disabled={locked && !active}
                onClick={() => onPick(item)}
                className={`ds-focus flex h-full w-full flex-col rounded-2xl border p-4 text-left transition-colors ${
                  active ? "border-brand-600 bg-brand-50/60 dark:bg-brand-500/10" : "border-edge-1 bg-surface-1 hover:border-edge-2"
                } disabled:opacity-50`}
              >
                <span className="flex items-center gap-2">
                  <span className="ds-category-icon bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                    {Icon && <Icon size={18} aria-hidden="true" />}
                  </span>
                  <span className="text-sm font-bold text-ink-1">{item.name}</span>
                  {active && <Check size={16} aria-hidden="true" className="ml-auto text-brand-700" />}
                </span>
                <span className="mt-3 block text-xs leading-relaxed text-ink-3">{item.summary}</span>
                <span className="mt-3 block text-2xs font-semibold text-ink-4">
                  {item.attachment ? `Attaches to ${item.attachment.toLowerCase()}` : "No record attached — tell the story on its own"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function AttachStep({ kind, options, subjectId, onSubject, destinationUrl, onDestination, locked }) {
  if (kind === "sponsored") {
    return (
      <section className="mt-6" aria-labelledby="attach-heading">
        <h2 id="attach-heading" className="ds-title">Where should the button go?</h2>
        <p className="ds-meta mt-1">A sponsored edition is labelled Sponsored everywhere it appears.</p>
        <Input
          className="mt-4"
          label="Destination link"
          placeholder="https://partner.example/offer"
          value={destinationUrl}
          onChange={(event) => onDestination(event.target.value)}
          hint="An https:// address. The reader leaves Wasta when they tap it."
          inputMode="url"
        />
      </section>
    );
  }

  const nothing = NOTHING_TO_ATTACH[kind];
  return (
    <section className="mt-6" aria-labelledby="attach-heading">
      <h2 id="attach-heading" className="ds-title">
        Which {categoryLabel(kind).toLowerCase()} is this about?
      </h2>
      <p className="ds-meta mt-1">
        Its date, place, price and numbers are read from the record itself, so you never type them here.
      </p>
      {options.length === 0 && nothing && (
        <div className="ds-panel mt-4 p-4">
          <p className="text-sm font-semibold text-ink-1">You have none yet.</p>
          <p className="ds-meta mt-1">An edition presents something that already exists. Make one first, then come back.</p>
          <Button as={Link} to={nothing.to} size="sm" className="mt-3">{nothing.label}</Button>
        </div>
      )}
      <ul className="mt-4 space-y-2">
        {options.map((item) => (
          <li key={item.id}>
            <label className={`ds-card flex cursor-pointer items-start gap-3 p-3 ${subjectId === item.id ? "border-brand-600" : ""}`}>
              <input
                type="radio"
                name="subject"
                className="mt-1 h-4 w-4 accent-brand-600"
                checked={subjectId === item.id}
                disabled={locked}
                onChange={() => onSubject(item.id)}
              />
              <span className="min-w-0">
                <span className="block text-sm font-bold text-ink-1">{item.title}</span>
                {item.subtitle && <span className="mt-0.5 block text-xs text-ink-3">{item.subtitle}</span>}
                {item.facts?.length > 0 && (
                  <span className="mt-1 block text-2xs text-ink-4">
                    {item.facts.map((fact) => `${fact.label}: ${fact.value}`).join(" · ")}
                  </span>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {locked && <p className="ds-meta mt-3">The record an edition is attached to cannot be swapped. Start a new edition to present a different one.</p>}
    </section>
  );
}

function WriteStep({
  title, onTitle, summary, onSummary, coverUrl, onCover, tone, onTone, section, onSection,
  slides, onSlide, onMove, onRemove, onAdd, uploading, onUpload, subject, destinationUrl, kind,
}) {
  return (
    <section className="mt-6 space-y-6" aria-labelledby="write-heading">
      <div>
        <h2 id="write-heading" className="ds-title">Write it</h2>
        <p className="ds-meta mt-1">One card per slide. The last one carries the button.</p>
      </div>

      <div className="ds-card space-y-4 p-4">
        <Input
          label="Title"
          required
          value={title}
          onChange={(event) => onTitle(event.target.value)}
          placeholder="A title people will stop for"
          maxLength={200}
        />
        <Textarea
          label="One line about it"
          value={summary}
          onChange={(event) => onSummary(event.target.value)}
          placeholder="Shown under the title on the cover, when the cover has no line of its own."
          rows={2}
          maxLength={400}
        />
        <Select
          label="Publication desk"
          hint="Where the story lands on the African Stories Network. Optional — pick one so its readers can find it."
          value={section}
          onChange={(event) => onSection(event.target.value)}
          placeholder="No desk"
          options={PUBLICATIONS.map((desk) => ({ value: desk.key, label: `${desk.name} — ${desk.blurb}` }))}
        />
        <div>
          <p className="mb-1.5 text-2xs font-semibold text-ink-2">Cover</p>
          <div className="flex items-start gap-3">
            <EditionCover
              title={title || "Your title"}
              coverUrl={coverUrl}
              tone={tone}
              category={kind || "story"}
              compact
              className="h-28 w-20 shrink-0 rounded-xl"
            />
            <div className="min-w-0 flex-1">
              <div role="radiogroup" aria-label="Cover colour" className="flex flex-wrap gap-2">
                {TONE_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={tone === key}
                    aria-label={themeFor(key).label}
                    onClick={() => onTone(key)}
                    className={`ds-focus h-8 w-8 rounded-full border-2 ${themeFor(key).swatch} ${
                      tone === key ? "border-brand-600 ring-2 ring-brand-500/40" : "border-surface-1"
                    }`}
                  />
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <FileButton
                  label={coverUrl ? "Change photo" : "Add a photo"}
                  accept="image/*"
                  icon={ImageIcon}
                  busy={uploading === "cover"}
                  onFile={(file) => onUpload(file, (data) => onCover(data.url), "cover")}
                />
                {coverUrl && (
                  <Button variant="ghost" size="sm" onClick={() => onCover("")}>Use the colour only</Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <ol className="space-y-3">
        {slides.map((slide, index) => (
          <li key={index} className="ds-card p-4">
            <SlideEditor
              slide={slide}
              index={index}
              total={slides.length}
              subject={subject}
              onChange={(patch) => onSlide(index, patch)}
              onMove={(delta) => onMove(index, delta)}
              onRemove={() => onRemove(index)}
              uploading={uploading}
              onUpload={onUpload}
              destinationUrl={destinationUrl}
            />
          </li>
        ))}
      </ol>

      {slides.length < MAX_SLIDES && (
        <div>
          <p className="ds-eyebrow">Add a slide</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {SLIDE_KINDS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onAdd(item.key)}
                className="ds-focus inline-flex min-h-9 items-center gap-1.5 rounded-full border border-edge-2 px-3 text-2xs font-bold text-ink-3 hover:bg-surface-2"
              >
                <Plus size={12} aria-hidden="true" /> {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

const KIND_LABEL = { cover: "Cover", story: "A scene", list: "A list", media: "A file", quote: "A line", action: "The next step" };

function SlideEditor({ slide, index, total, subject, destinationUrl, onChange, onMove, onRemove, uploading, onUpload }) {
  const set = (patch) => onChange(patch);
  const bullets = slide.bullets || [];
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className="ds-eyebrow">{index + 1} · {KIND_LABEL[slide.kind] || slide.kind}</p>
        <div className="flex items-center gap-0.5">
          <button type="button" aria-label={`Move slide ${index + 1} up`} disabled={index === 0}
            onClick={() => onMove(-1)} className="ds-focus grid h-9 w-9 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 disabled:opacity-30">
            <ArrowUp size={15} aria-hidden="true" />
          </button>
          <button type="button" aria-label={`Move slide ${index + 1} down`} disabled={index === total - 1}
            onClick={() => onMove(1)} className="ds-focus grid h-9 w-9 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 disabled:opacity-30">
            <ArrowDown size={15} aria-hidden="true" />
          </button>
          {slide.kind !== "cover" && (
            <button type="button" aria-label={`Remove slide ${index + 1}`} onClick={onRemove}
              className="ds-focus grid h-9 w-9 place-items-center rounded-lg text-ink-3 hover:bg-surface-2">
              <Trash2 size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {slide.prompt && <p className="ds-meta mt-1">{slide.prompt}</p>}

      <div className="mt-3 space-y-3">
        {slide.kind === "quote" ? (
          <>
            <Textarea label="The line" rows={3} value={slide.body} maxLength={1200}
              onChange={(event) => set({ body: event.target.value })} />
            <Input label="Who said it" value={slide.heading} maxLength={120}
              onChange={(event) => set({ heading: event.target.value })} />
          </>
        ) : (
          <Input
            label={slide.kind === "cover" ? "Cover title" : "Heading"}
            value={slide.heading}
            maxLength={120}
            placeholder={slide.kind === "cover" ? "Leave empty to use the edition title" : slide.hint || ""}
            onChange={(event) => set({ heading: event.target.value })}
          />
        )}

        {slide.kind === "list" && (
          <div>
            <p className="mb-1.5 text-2xs font-semibold text-ink-2">Lines</p>
            <ul className="space-y-2">
              {bullets.map((line, i) => (
                <li key={i} className="flex items-center gap-2">
                  <input
                    aria-label={`Line ${i + 1}`}
                    value={line}
                    maxLength={140}
                    onChange={(event) => set({
                      bullets: bullets.map((old, at) => (at === i ? event.target.value : old)),
                    })}
                    className="h-10 w-full rounded-xl border border-edge-2 bg-surface-0 px-3 text-sm text-ink-1 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15"
                  />
                  <button type="button" aria-label={`Remove line ${i + 1}`}
                    onClick={() => set({ bullets: bullets.filter((_, at) => at !== i) })}
                    className="ds-focus grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-surface-2">
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            {bullets.length < 6 && (
              <Button variant="ghost" size="sm" icon={Plus} className="mt-2"
                onClick={() => set({ bullets: [...bullets, ""] })}>
                Add a line
              </Button>
            )}
          </div>
        )}

        {(slide.kind === "story" || slide.kind === "list" || slide.kind === "media" || slide.kind === "action" || slide.kind === "cover") && (
          <Textarea
            label={slide.kind === "action" ? "A line above the button" : slide.kind === "cover" ? "A line under the title" : "Words"}
            rows={slide.kind === "story" ? 5 : 2}
            value={slide.body}
            maxLength={1200}
            onChange={(event) => set({ body: event.target.value })}
          />
        )}

        {(slide.kind === "media" || slide.kind === "cover") && (
          <div>
            <p className="mb-1.5 text-2xs font-semibold text-ink-2">
              {slide.kind === "cover" ? "Cover photo (optional)" : "File"}
            </p>
            {slide.media_url ? (
              <div className="flex items-center gap-2">
                <span className="truncate text-xs text-ink-3">{slide.media_url.split("/").pop()}</span>
                <Button variant="ghost" size="xs" onClick={() => set({ media_url: "", media_kind: null })}>Remove</Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {slide.kind === "media" && (
                  <FileButton label="Voice note" accept="audio/*" icon={Mic} busy={uploading === `audio-${index}`}
                    onFile={(file) => onUpload(file, (data) => set({ media_url: data.url, media_kind: data.kind }), `audio-${index}`)} />
                )}
                {slide.kind === "media" && (
                  <FileButton label="Clip" accept="video/*" icon={Film} busy={uploading === `video-${index}`}
                    onFile={(file) => onUpload(file, (data) => set({ media_url: data.url, media_kind: data.kind }), `video-${index}`)} />
                )}
                <FileButton label="Photo" accept="image/*" icon={ImageIcon} busy={uploading === `image-${index}`}
                  onFile={(file) => onUpload(file, (data) => set({ media_url: data.url, media_kind: data.kind }), `image-${index}`)} />
              </div>
            )}
          </div>
        )}

        {slide.kind === "action" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Button label" value={slide.cta_label} maxLength={60}
              placeholder={subject?.cta || slide.ctaHint || "Open"}
              onChange={(event) => set({ cta_label: event.target.value })} />
            {/* What the button opens when nothing is typed: the record's own
                page, the sponsor's destination, or — for a story — nothing. */}
            <Input label="Where it goes" value={slide.cta_url} maxLength={500}
              placeholder={subject?.url || destinationUrl || "A page on Wasta, or https://…"}
              onChange={(event) => set({ cta_url: event.target.value })} />
          </div>
        )}
      </div>
    </div>
  );
}

/** A real file input, reached through a button that looks like one. */
function FileButton({ label, accept, icon: Icon, busy, onFile }) {
  return (
    <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-edge-2 bg-surface-1 px-3 text-xs font-semibold text-ink-1 hover:bg-surface-2 focus-within:ring-2 focus-within:ring-brand-500/60">
      {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Icon size={14} aria-hidden="true" />}
      {busy ? "Uploading…" : label}
      <input
        type="file"
        accept={accept}
        className="sr-only"
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          onFile(file);
        }}
      />
    </label>
  );
}
