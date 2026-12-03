import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Layers, Plus } from "lucide-react";
import Button from "@/components/ui/Button";
import Shelf from "@/components/ui/Shelf";
import AddDeckDialog from "@/components/decks/AddDeckDialog";
import DeckPlate from "@/components/decks/DeckPlate";
import DeckReader from "@/components/decks/DeckReader";
import { EDITIONS, TOPICS, listLocalDecks, removeLocalDeck, saveLocalDeck } from "@/lib/marketingDecks";

const FILTERS = [["all", "All"], ...Object.entries(TOPICS).map(([id, t]) => [id, t.filter])];

export default function MarketingDeckShelf({ accountId }) {
  const [filter, setFilter] = useState("all");
  const [local, setLocal] = useState([]);
  const [storage, setStorage] = useState("loading");
  const [message, setMessage] = useState("");
  const [adding, setAdding] = useState(false);
  const [reading, setReading] = useState(null);
  const addButton = useRef(null);
  const closeAdd = useCallback(() => setAdding(false), []);
  const closeReader = useCallback(() => setReading(null), []);

  useEffect(() => {
    if (!accountId) return;
    let live = true;
    listLocalDecks(accountId).then((rows) => {
      if (live) { setLocal(rows); setStorage("ready"); }
    }).catch(() => { if (live) setStorage("unavailable"); });
    return () => { live = false; };
  }, [accountId]);

  const cards = [...local, ...EDITIONS].filter((c) => filter === "all" || c.category === filter);
  async function add(input) {
    let card;
    try { card = await saveLocalDeck(accountId, input); }
    catch { throw new Error("Could not save this deck on this device. Check browser storage or try a smaller file."); }
    setLocal((rows) => [card, ...rows]);
    setFilter((f) => f === "all" ? f : card.category);
    setMessage(`Added “${card.title}” to this device.`);
  }
  async function remove(id) {
    await removeLocalDeck(accountId, id);
    setLocal((rows) => rows.filter((c) => c.id !== id));
    setReading(null); setMessage("Deck removed from this device.");
    addButton.current?.focus({ preventScroll: true });
  }

  return (
    <section aria-labelledby="marketing-deck-heading" className="min-w-0 space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          {/* "Wasta Editions" is the public publishing space now; this shelf is
              the marketing library that sits beside it, and says so. */}
          <p className="ds-eyebrow flex items-center gap-1.5"><Layers size={13} aria-hidden="true" /> Editorial library</p>
          <h2 className="ds-title mt-0.5" id="marketing-deck-heading">Marketing decks</h2>
        </div>
        {accountId && <Button ref={addButton} size="sm" variant="secondary" icon={Plus} className="ds-focus min-h-11 shrink-0" disabled={storage !== "ready"} onClick={() => setAdding(true)}>Add deck</Button>}
      </div>
      <p className="max-w-xl text-xs leading-relaxed text-ink-3">Field guides, product stories and campaign playbooks, collected as a browsable library. New editions sit beside the ones you add yourself.</p>
      {storage === "unavailable" && <p className="ds-meta">Browser storage is unavailable. You can still read and download the Wasta editions.</p>}
      <Shelf ariaLabel="Marketing PowerPoints" arrows="always" fade={false} resetKey={`${filter}:${local[0]?.id || ""}`}
        toolbar={<div role="group" aria-label="Filter decks by topic" className="flex flex-wrap items-center gap-1">
          {FILTERS.map(([id, name]) => <button type="button" key={id} aria-pressed={filter === id} onClick={() => { setFilter(id); setMessage(""); }}
            className="ds-focus min-h-11 sm:min-h-9 rounded-full border border-edge-2 px-3 text-2xs font-bold text-ink-3 hover:bg-surface-2 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white">{name}</button>)}
        </div>}>
        {cards.map((card) => <div key={card.id} role="listitem" className="shelf-item w-[78%] max-w-[18rem] sm:w-[17rem]">
          <button type="button" aria-label={`Read ${card.title}`} aria-haspopup="dialog" aria-describedby={`deck-topic-${card.id} deck-count-${card.id}`} onClick={() => setReading(card)}
            className="ds-focus ds-card ds-card-interactive group flex h-full w-full flex-col overflow-hidden text-left focus-visible:ring-inset">
            <DeckPlate title={card.title} category={card.category} image={card.cover} />
            <span className="flex w-full flex-1 flex-col px-3.5 py-3">
              <span className="flex items-center justify-between gap-2 text-micro font-bold uppercase tracking-wide text-ink-3">
                <span id={`deck-topic-${card.id}`}>{TOPICS[card.category].label}</span><span className="shrink-0 font-mono font-medium">.pptx</span>
              </span>
              <span className="my-1 line-clamp-2 break-words text-base font-bold leading-snug text-ink-1">{card.title}</span>
              <span className="mt-auto flex items-end justify-between gap-2 text-2xs text-ink-3">
                <span id={`deck-count-${card.id}`}>{card.count} {card.count === 1 ? "slide" : "slides"}{card.local ? " · On this device" : ""}</span>
                <ArrowUpRight size={16} aria-hidden="true" className="text-brand-700 dark:text-brand-300" />
              </span>
            </span>
          </button>
        </div>)}
      </Shelf>
      <p role="status" className={message ? "ds-meta" : "sr-only"}>{message || `${cards.length} decks`}</p>
      {adding && <AddDeckDialog initialCategory={filter === "all" ? null : filter} onClose={closeAdd} onSave={add} />}
      {reading && <DeckReader key={reading.id} card={reading} accountId={accountId} onClose={closeReader} onRemove={remove} />}
    </section>
  );
}
