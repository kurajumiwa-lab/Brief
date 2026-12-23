/**
 * THE NEAR-YOU EDIT — campaign aura over real goods.
 *
 * SharkNinja's homepage proves the trick: a bold line and persona tabs turn a
 * product grid into a destination (docs/market-read-sharkninja.md). This is
 * that pattern at business altitude over REAL nearby goods: the tabs are
 * derived from the categories actually present beside you — nothing invented —
 * and they filter the same records shown below. One record, one place,
 * curated. Renders nothing without at least two real category groups.
 */

const labelFor = (category) =>
  String(category).replace(/\b\w/g, (m) => m.toUpperCase());

export function editTabs(items = []) {
  const counts = new Map();
  for (const item of items) {
    const key = String(item?.category || "").trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([category]) => category);
}

export default function CuratedEdit({ items = [], active = "all", onChange, occasion = null }) {
  const tabs = editTabs(items);
  if (tabs.length < 2) return null;
  return (
    <section data-testid="curated-edit" aria-label="The near-you edit">
      {/* The campaign card is the loud one (docs/frameless-home.md): one
          --tint — the palette's merchandising voice — themes the whole card. */}
      <div className="rounded-card bg-surface-1 p-4 tint-card" style={{ "--tint": "var(--accent-600)" }}>
        <p className="text-micro font-semibold uppercase tracking-[0.22em] text-ink-3">
          The near-you edit
        </p>
        <h2 className="mt-1.5 font-serif text-2xl leading-none text-ink-1">
          Find your perfect match, near you.
        </h2>
        {/* The trade-calendar kicker (docs/market-read-sharkninja.md P2): a real
            upcoming event, named because it is real. Silent without one. */}
        {occasion ? (
          <p data-testid="edit-occasion" className="mt-1.5 text-2xs font-semibold text-ink-3">
            Ahead of {occasion}.
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Edit filters">
          {[{ key: "all", label: "All" }, ...tabs.map((t) => ({ key: t, label: labelFor(t) }))].map((tab) => {
            const isActive = active === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`edit-tab-${tab.key}`}
                onClick={() => onChange?.(tab.key)}
                className={
                  isActive
                    ? "rounded-full bg-ink-1 px-3.5 py-1.5 text-2xs font-semibold text-white"
                    : "rounded-full border border-edge-2 bg-surface-1 px-3.5 py-1.5 text-2xs font-semibold text-ink-2 hover:border-edge-3 hover:text-ink-1"
                }
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
