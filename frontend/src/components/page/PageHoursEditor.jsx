import { Plus, X } from "lucide-react";
import { MAX_WINDOWS_PER_DAY } from "@/lib/businessHours";

/**
 * OPENING HOURS — a week, drawn.
 *
 * A day is either open, with one or more windows, or closed. A day that is
 * not open is simply not sent: the page shows the hours it has, and "Open
 * now" is read from those. Times are East Africa Time, like everything else
 * on the page.
 */
export default function PageHoursEditor({ week = [], onChange }) {
  const setDay = (index, patch) =>
    onChange(week.map((entry, position) => (position === index ? { ...entry, ...patch } : entry)));

  const toggle = (index) => {
    const entry = week[index];
    setDay(index, entry.open
      ? { open: false, windows: [] }
      : { open: true, windows: entry.windows.length ? entry.windows : [{ start: "08:00", end: "17:00" }] });
  };

  const setWindow = (index, windowIndex, patch) =>
    setDay(index, {
      windows: week[index].windows.map((window, position) =>
        (position === windowIndex ? { ...window, ...patch } : window)),
    });

  const addWindow = (index) =>
    setDay(index, { windows: [...week[index].windows, { start: "09:00", end: "13:00" }] });

  const removeWindow = (index, windowIndex) =>
    setDay(index, { windows: week[index].windows.filter((_, position) => position !== windowIndex) });

  return (
    <div className="space-y-2" data-testid="page-hours">
      {week.map((entry, index) => (
        <div key={entry.day} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-edge-1 bg-surface-0 px-3 py-2">
          <label className="flex w-32 shrink-0 items-center gap-2 text-sm font-medium text-ink-1">
            <input
              type="checkbox"
              checked={entry.open}
              onChange={() => toggle(index)}
              aria-label={`Open on ${entry.day}`}
            />
            {entry.day}
          </label>

          {!entry.open ? (
            <span className="text-xs text-ink-4">Closed</span>
          ) : (
            <>
              {entry.windows.map((window, windowIndex) => (
                <span key={windowIndex} className="flex items-center gap-1.5">
                  <input
                    type="time"
                    value={window.start || ""}
                    onChange={(event) => setWindow(index, windowIndex, { start: event.target.value })}
                    aria-label={`${entry.day} opening time${entry.windows.length > 1 ? ` ${windowIndex + 1}` : ""}`}
                    className="rounded-lg border border-edge-2 bg-surface-1 px-2 py-1 text-xs text-ink-1"
                  />
                  <span className="text-xs text-ink-4">to</span>
                  <input
                    type="time"
                    value={window.end || ""}
                    onChange={(event) => setWindow(index, windowIndex, { end: event.target.value })}
                    aria-label={`${entry.day} closing time${entry.windows.length > 1 ? ` ${windowIndex + 1}` : ""}`}
                    className="rounded-lg border border-edge-2 bg-surface-1 px-2 py-1 text-xs text-ink-1"
                  />
                  {entry.windows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeWindow(index, windowIndex)}
                      aria-label={`Remove ${entry.day} hours ${windowIndex + 1}`}
                      className="rounded-full p-1 text-ink-4 hover:bg-surface-2 hover:text-ink-1"
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  )}
                </span>
              ))}
              {entry.windows.length < MAX_WINDOWS_PER_DAY && (
                <button
                  type="button"
                  onClick={() => addWindow(index)}
                  className="inline-flex items-center gap-1 text-2xs font-bold text-brand-700 dark:text-brand-300"
                >
                  <Plus size={11} aria-hidden="true" />
                  Add hours
                </button>
              )}
            </>
          )}
        </div>
      ))}
      <p className="text-2xs text-ink-4">
        East Africa Time. A window that ends before it starts runs overnight — 18:00 to 02:00 is a
        bar, not a mistake.
      </p>
    </div>
  );
}
