import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Trash2 } from "lucide-react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { TOPICS, readLocalDeck } from "@/lib/marketingDecks";
import DeckPlate, { useAssetUrl } from "./DeckPlate";

export default function DeckReader({ card, accountId, onClose, onRemove }) {
  const [book, setBook] = useState(card.local ? null : card);
  const [page, setPage] = useState(0);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState("");
  const start = useRef(null);
  const url = useAssetUrl(book?.original);
  useEffect(() => {
    if (!card.local) return;
    let live = true;
    readLocalDeck(accountId, card.id).then((record) => {
      if (!record) throw new Error();
      if (live) setBook(record);
    }).catch(() => { if (live) setError("This device copy could not be opened. Close the reader and add the original again."); });
    return () => { live = false; };
  }, [accountId, card]);

  const slide = book?.slides[page];
  const move = (by) => setPage((i) => Math.max(0, Math.min(card.count - 1, i + by)));
  const prev = page === 0;
  const last = page === card.count - 1;

  return (
    <Modal open size="lg" title={card.title} onClose={onClose}
      description={card.summary || `${TOPICS[card.category].label} · On this device`}
      onKeyDown={(e) => {
        if (!slide || e.altKey || e.ctrlKey || e.metaKey || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
        e.preventDefault(); move(e.key === "ArrowLeft" ? -1 : 1);
      }}
      footer={url && <div className="flex w-full flex-col items-stretch gap-2 min-[400px]:flex-row min-[400px]:items-center min-[400px]:justify-between">
        <span className="text-2xs font-medium text-ink-3">Editable .pptx</span>
        <a className="ds-cta ds-focus" href={url} download={book.filename}><Download size={16} aria-hidden="true" /> Download PowerPoint</a>
      </div>}
    >
      {!book && !error && <p role="status" className="ds-meta">Opening your deck…</p>}
      {slide && <>
        <div className="overflow-hidden rounded-xl border border-edge-1">
          <div className="touch-pan-y" onTouchStart={(e) => {
            const t = e.touches[0]; start.current = e.touches.length === 1 ? [t.clientX, t.clientY] : null;
          }} onTouchCancel={() => { start.current = null; }} onTouchEnd={(e) => {
            const p = start.current; start.current = null;
            const t = e.changedTouches[0];
            if (!t || !p || e.touches.length) return;
            const dx = t.clientX - p[0];
            if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(t.clientY - p[1])) move(dx < 0 ? 1 : -1);
          }}>
            <DeckPlate reader title={slide.title} category={card.category} image={slide.image} />
          </div>
          <div className="flex items-center justify-between gap-3 bg-surface-1 px-1.5 py-0.5">
            <button type="button" aria-label="Previous slide" aria-disabled={prev} onClick={() => move(-1)} className="ds-focus ds-tap-icon text-ink-2 hover:bg-surface-2 aria-disabled:opacity-30"><ChevronLeft size={19} /></button>
            <span role="status" aria-atomic="true" className="text-xs font-semibold tabular-nums text-ink-2">Slide {page + 1} of {card.count}</span>
            <button type="button" aria-label="Next slide" aria-disabled={last} onClick={() => move(1)} className="ds-focus ds-tap-icon text-ink-2 hover:bg-surface-2 aria-disabled:opacity-30"><ChevronRight size={19} /></button>
          </div>
        </div>
        <article className="mt-4 space-y-2 break-words text-sm leading-relaxed">
          <h3 className="ds-title">{slide.title}</h3>
          {slide.text && <p className="whitespace-pre-line text-ink-2">{slide.text}</p>}
          <h4 className="ds-eyebrow pt-1">Speaker notes</h4>
          <p className="whitespace-pre-line text-ink-3">{slide.note || "No speaker notes on this slide."}</p>
          {card.local && !slide.image && <p className="ds-meta">Text preview. Download the original for images, charts and formatting.</p>}
        </article>
      </>}
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      {card.local && <div className="mt-4 border-t border-edge-1 pt-2">
        {confirmRemove ? <div>
          <p className="text-xs text-ink-2">Remove the copy on this shelf? Your original file won’t change.</p>
          <div className="mt-2 flex gap-2"><Button variant="secondary" onClick={() => setConfirmRemove(false)}>Keep deck</Button>
            <Button variant="danger" onClick={async () => { try { await onRemove(card.id); } catch { setError("Could not remove the copy. Please try again."); } }}>Remove copy</Button></div>
        </div> : <button type="button" className="ds-action ds-focus text-ink-3" onClick={() => setConfirmRemove(true)}><Trash2 size={14} aria-hidden="true" /> Remove from this device</button>}
      </div>}
    </Modal>
  );
}
