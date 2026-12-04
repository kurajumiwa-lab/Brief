import { useEffect, useId, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import Input from "@/components/ui/Input";
import { cn } from "@/lib/utils";
import { usePlaceSuggestions } from "@/lib/usePlaceSuggestions";

/**
 * A PLACE FIELD — type a place, choose from what comes back.
 *
 * One control, used wherever a person names a place: the area they want to
 * look around, and where their business is. It never decides for them. Every
 * candidate says what it is (county, town, estate, street, landmark) and where
 * it sits, and pressing Enter with nothing highlighted hands the raw text to
 * the caller instead of picking the first row.
 *
 * The list is a listbox: arrows move, Enter picks, Escape closes.
 */

const KIND_LABEL = {
  county: "County",
  town: "Town",
  estate: "Estate",
  street: "Street",
  landmark: "Landmark",
  region: "Region",
  place: "Place",
};

export default function PlaceField({
  label,
  value,
  onChange,
  onPick,
  onEnterText,
  placeholder,
  hint,
  disabled = false,
  testId,
  /** Keep only the candidates this returns true for. */
  accept,
  inputProps = {},
  className,
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrapRef = useRef(null);
  const listId = useId();
  const { places, remote, clear } = usePlaceSuggestions(open ? value : "", { enabled: open && !disabled });

  const rows = accept ? places.filter(accept) : places;

  useEffect(() => { setActive(-1); }, [value]);

  // A press anywhere else closes the list. Without this the candidates stay
  // over the screen after the person has moved on.
  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const pick = (place) => {
    setOpen(false);
    clear();
    onPick?.(place);
  };

  const onKeyDown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) { setOpen(true); return; }
      setActive((i) => (rows.length ? (i + 1) % rows.length : -1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => (rows.length ? (i - 1 + rows.length) % rows.length : -1));
    } else if (event.key === "Escape") {
      setOpen(false);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (open && active >= 0 && rows[active]) pick(rows[active]);
      else onEnterText?.();
    }
  };

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <Input
        label={label}
        value={value}
        onChange={(event) => { onChange(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        hint={hint}
        disabled={disabled}
        data-testid={testId}
        role="combobox"
        aria-expanded={open && rows.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        {...inputProps}
      />

      {open && value.trim().length >= 2 && (
        <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-xl border border-edge-2 bg-surface-1 shadow-lg">
          {rows.length > 0 ? (
            <ul id={listId} role="listbox" data-testid="place-suggestions" className="max-h-64 overflow-y-auto py-1">
              {rows.map((place, index) => (
                <li key={`${place.label}-${place.latitude}-${place.longitude}`} role="option" aria-selected={index === active}>
                  <button
                    type="button"
                    onClick={() => pick(place)}
                    onMouseEnter={() => setActive(index)}
                    className={cn(
                      "flex w-full items-start gap-2 px-3 py-2 text-left transition-colors",
                      index === active ? "bg-surface-2" : "hover:bg-surface-2",
                    )}
                  >
                    <MapPin size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-brand-600 dark:text-brand-300" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-ink-1">{place.label}</span>
                      {place.detail && (
                        <span className="block truncate text-2xs text-ink-4">{place.detail}</span>
                      )}
                    </span>
                    <span className="shrink-0 rounded-full border border-edge-2 px-2 py-0.5 text-2xs font-semibold text-ink-3">
                      {KIND_LABEL[place.kind] || "Place"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-2 text-2xs text-ink-4" data-testid="place-suggestions-empty">
              {remote === "searching"
                ? "Looking…"
                : remote === "unavailable"
                  ? "Counties and towns are listed offline. Streets and landmarks need a connection — try a town name."
                  : "No match yet. Press Enter to search for exactly what you typed."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
