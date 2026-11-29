import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { apiError } from "@/lib/api";

export const goals = [
  { value: "sale", label: "Paid sale" },
  { value: "new_customer", label: "First paying customer" },
];
export const goalName = (goal) => goals.find((g) => g.value === goal)?.label;
export { formatKes as kes } from "@/lib/receipts";
export const endDay = (value) =>
  new Intl.DateTimeFormat("en-KE", {
    timeZone: "Africa/Nairobi",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));

// Key responses to the actual read, so moving between someone else's offer
// and your ledger never flashes old data or applies a late response.
export function useRead(load) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState({});
  useEffect(() => {
    let live = true;
    load()
      .then(({ data }) => {
        if (live) setState({ load, version, data });
      })
      .catch((err) => {
        if (live) setState({ load, version, error: apiError(err, "Could not load this page.") });
      });
    return () => {
      live = false;
    };
  }, [load, version]);
  return {
    ...(state.load === load && state.version === version ? state : {}),
    reload: () => setVersion((v) => v + 1),
  };
}

export function useWrite() {
  const latch = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action) {
    if (latch.current) return false;
    latch.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
      return true;
    } catch (e) {
      setError(apiError(e, "Could not confirm this action. Check your records before retrying."));
      return false;
    } finally {
      latch.current = false;
      setBusy(false);
    }
  }
  return { run, busy, error };
}

export function ReadState({ read }) {
  return read.error ? (
    <div role="alert" className="space-y-2 rounded-xl bg-surface-2 p-3 text-sm">
      {read.error}{" "}
      <Button size="sm" variant="secondary" onClick={read.reload}>
        Try again
      </Button>
    </div>
  ) : (
    <p role="status" className="p-4 text-sm text-ink-3">
      Loading…
    </p>
  );
}

export function Pager({ offset, next, setOffset, size = 20 }) {
  return (
    (offset > 0 || next != null) && (
      <nav aria-label="Results pages" className="flex gap-2">
        {offset > 0 && (
          <Button variant="secondary" size="sm" onClick={() => setOffset(Math.max(0, offset - size))}>
            Previous page
          </Button>
        )}
        {next != null && (
          <Button variant="secondary" size="sm" onClick={() => setOffset(next)}>
            Next page
          </Button>
        )}
      </nav>
    )
  );
}
