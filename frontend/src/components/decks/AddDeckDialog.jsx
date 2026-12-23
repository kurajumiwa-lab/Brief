import { useEffect, useRef, useState } from "react";
import { ImagePlus, Plus } from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import Select from "@/components/ui/Select";
import { TOPICS } from "@/lib/marketingDecks";

const fileClass = "block w-full min-w-0 rounded-xl bg-surface-2 p-2 text-xs font-medium text-ink-2 shadow-[var(--shadow-field)] file:mr-2 file:rounded-lg file:border-0 file:bg-surface-3 file:px-3 file:py-2 file:font-semibold file:text-ink-1";

export default function AddDeckDialog({ initialCategory, onClose, onSave }) {
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(initialCategory || "article");
  const [images, setImages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const live = useRef(false);
  const imageInput = useRef(null);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  async function submit(event) {
    event.preventDefault();
    if (!file || busy) return;
    if (!title.trim()) { setError("Give this deck a title."); return; }
    setBusy(true);
    setError("");
    try {
      const { importSlides } = await import("@/lib/readPowerPoint");
      const slides = await importSlides(file, images);
      if (!live.current) return;
      await onSave({ title: title.trim(), category, slides, file });
      if (live.current) onClose();
    } catch (err) {
      if (live.current) setError(err?.message || "This deck could not be added.");
    } finally {
      if (live.current) setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Add a marketing deck" description="Saved for your account in this browser. Nothing is uploaded or published.">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="deck-file" className="mb-1 block text-xs font-semibold text-ink-2">PowerPoint file</label>
          <input id="deck-file" type="file" accept=".pptx" required disabled={busy} aria-describedby="deck-file-hint" className={fileClass}
            onChange={(e) => {
              const next = e.target.files?.[0] || null;
              setFile(next); setTitle(next?.name.replace(/\.pptx$/i, "").slice(0, 100) || ""); setError("");
            }} />
          <p id="deck-file-hint" className="ds-meta mt-1.5">.pptx · Up to 20 MB and 60 slides. Slide text and speaker notes are read from your file.</p>
        </div>
        <Input label="Deck title" value={title} maxLength={100} required disabled={busy} onChange={(e) => setTitle(e.target.value)} />
        <Select label="Topic" options={Object.entries(TOPICS).map(([value, topic]) => ({ value, label: topic.label }))}
          value={category} disabled={busy} onChange={(e) => setCategory(e.target.value)} />
        <details className="rounded-xl border border-edge-1 bg-surface-1 p-3">
          <summary className="ds-focus cursor-pointer text-xs font-bold text-ink-2"><ImagePlus size={15} aria-hidden="true" className="mr-1 inline" /> Match the slide layout (optional)</summary>
          <label htmlFor="deck-images" className="mb-1 mt-3 block text-xs font-semibold text-ink-2">Slide images</label>
          <p id="deck-images-hint" className="ds-meta mb-2">Export all slides as PNG or JPEG in PowerPoint, then select them together (30 MB total). Files are shown in filename order: Slide1, Slide2, … Without images, the reader shows text instead.</p>
          <input id="deck-images" ref={imageInput} type="file" accept="image/jpeg,image/png" multiple disabled={busy} aria-describedby="deck-images-hint" className={fileClass}
            onChange={(e) => { setImages(Array.from(e.target.files || [])); setError(""); }} />
          {!!images.length && <button type="button" disabled={busy} className="ds-action" onClick={() => { imageInput.current.value = ""; setImages([]); setError(""); }}>Clear images</button>}
        </details>
        {error && <p role="alert" className="rounded-xl bg-danger-soft p-3 text-xs font-semibold text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="lg" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="lg" icon={Plus} loading={busy} disabled={!file}>{busy ? "Adding deck…" : "Add to shelf"}</Button>
        </div>
      </form>
    </Modal>
  );
}
