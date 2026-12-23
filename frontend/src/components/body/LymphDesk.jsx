import { useCallback, useEffect, useState } from "react";
import { Droplets } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";
import { bodyAPI, apiError } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * THE LYMPHATIC REPORT ON THE CREATOR'S DESK (docs/physiology-map.md,
 * "what grows next"). The lymph drains what is stagnant and says it in
 * specifics — advice first, flagged only after a 7-day correction window,
 * resolved when the creator fixes it themselves. Silent when nothing is
 * wrong: an empty lymph renders nothing at all.
 */
export default function LymphDesk({ className = "" }) {
  const [findings, setFindings] = useState([]);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await bodyAPI?.lymph?.();
      setFindings(Array.isArray(res?.data) ? res.data : []);
    } catch {
      setFindings([]);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const resolve = async (id) => {
    setBusy(id);
    try {
      await bodyAPI.resolveLymph(id);
      toast.success("Resolved — the lymph notes the fix");
      await load();
    } catch (err) {
      toast.error(apiError(err, "That did not work"));
    } finally {
      setBusy("");
    }
  };

  if (findings.length === 0) return null;

  return (
    <section
      data-testid="lymph-desk"
      aria-labelledby="lymph-desk-heading"
      className={cn("rounded-2xl border border-edge-1 bg-surface-1 p-4", className)}
    >
      <div className="flex items-center gap-1.5">
        <Droplets size={14} className="shrink-0 text-brand-700 dark:text-brand-300" aria-hidden="true" />
        <h2 id="lymph-desk-heading" className="text-sm font-bold text-ink-1">Quality drain</h2>
      </div>
      <ul className="mt-2 space-y-2">
        {findings.map((f) => (
          <li key={f.id} className="rounded-xl bg-surface-0 p-3" data-testid="lymph-finding">
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-xs font-semibold text-ink-1">{f.headline}</p>
              <Badge size="xs" variant={f.state === "flagged" ? "amber" : "gray"}>
                {f.state === "flagged" ? "Correction window passed" : "Advice"}
              </Badge>
            </div>
            <p className="mt-1 text-2xs leading-relaxed text-ink-3">{f.advice}</p>
            <Button size="xs" variant="ghost" className="mt-1.5" loading={busy === f.id} onClick={() => resolve(f.id)}>
              Mark resolved
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-2xs text-ink-4">Advice first; a flag only after seven days. You do the correcting.</p>
    </section>
  );
}
