import { useEffect, useRef, useState } from "react";
import { Info, X } from "lucide-react";

/**
 * HOW WASTA WORKS — the glossary, deliberately small.
 *
 * The review asked for the vocabulary to be explained and was explicit that it
 * must NOT become another home section. So it is an info button in the Home
 * masthead that opens a short, scrollable list of the eleven words the product
 * uses with a specific meaning. Two columns on a phone, one tap to dismiss, no
 * card inside a card, no illustration, no tour.
 *
 * Each entry is a term and one sentence. If an explanation needs a second
 * paragraph, the term is wrong, not the entry.
 */
export const GLOSSARY = [
  ["Shelf", "A group of related things on Home, under one heading."],
  ["Card", "One item on a shelf — an image, a title and its price or date."],
  ["Listing", "Something for sale, hire or rent, published by a member."],
  ["Goods", "Products and supplies you can buy."],
  ["Services", "Skills and work you can hire."],
  ["Rentals", "Tools, vehicles and spaces you can borrow for a while."],
  ["Events", "Rounds and meetups with a date and a place."],
  ["Opportunity", "A request, a notice or a group looking for people."],
  ["Meet Nearby", "People close enough to trade, share a delivery or meet up."],
  ["Wasta Editions", "Stories, events and offers published by people on the network — and a way to publish your own."],
  ["Create", "Publish something: a listing, a round or a request."],
  ["Business workspace", "Your own page, stock and tools, reached from Profile."],
];

export default function GlossaryButton() {
  const [open, setOpen] = useState(false);
  const panel = useRef(null);
  const button = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", onKey);
    panel.current?.focus({ preventScroll: true });
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        data-testid="glossary-toggle"
        aria-expanded={open}
        aria-controls="glossary-panel"
        onClick={() => setOpen((v) => !v)}
        aria-label="How Wasta works"
        title="How Wasta works"
        className="ds-focus inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-2 text-micro font-bold text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink-1"
      >
        <Info size={13} aria-hidden="true" />
        {/* The words are the first thing to go on a narrow phone: the location
            pill beside it needs the room more than this does. */}
        <span className="hidden sm:inline">How Wasta works</span>
      </button>

      {open && (
        <div
          id="glossary-panel"
          ref={panel}
          role="dialog"
          aria-label="How Wasta works"
          tabIndex={-1}
          data-testid="glossary-panel"
          className="absolute right-0 z-30 mt-2 w-[min(22rem,calc(100vw-2.5rem))] rounded-2xl border border-edge-1 bg-surface-1 p-4 shadow-lg"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-extrabold text-ink-1">How Wasta works</p>
            <button
              type="button"
              aria-label="Close"
              onClick={() => { setOpen(false); button.current?.focus({ preventScroll: true }); }}
              className="ds-focus -mr-1 -mt-1 grid h-8 w-8 place-items-center rounded-lg text-ink-3 hover:bg-surface-2"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
          <dl className="mt-2 grid gap-2 sm:grid-cols-2">
            {GLOSSARY.map(([term, meaning]) => (
              <div key={term}>
                <dt className="text-2xs font-extrabold text-ink-1">{term}</dt>
                <dd className="text-2xs leading-relaxed text-ink-3">{meaning}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
