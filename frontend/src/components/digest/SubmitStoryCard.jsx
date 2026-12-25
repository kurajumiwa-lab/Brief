import { useState } from "react";
import { Link } from "react-router-dom";
import { PenLine } from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import { digestAPI } from "@/lib/api";
import { Input, Select } from "@/components/ui";

const DESKS = [
  { value: "enterprise", label: "Enterprise" },
  { value: "ideas", label: "Ideas" },
  { value: "experiences", label: "Experiences" },
  { value: "neighbourhoods", label: "Neighbourhoods" },
  { value: "networking-kitchen", label: "Networking Kitchen" },
];

/**
 * The submission desk — the Reader's Digest's paid trader stories, honest
 * about rewards: accepted stories earn network points (the platform holds no
 * money) plus a byline and the desk's editing. Lives in the feed; expands
 * inline; no new destination.
 */
export default function SubmitStoryCard({ compact = false }) {
  // `compact` (the home declutter, 2026-12-24): one quieter row until opened —
  // the same desk, the same rewards, less height on the scroll.
  const token = useAuthStore((s) => s.token);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ desk: "enterprise", title: "", body: "" });
  const [sent, setSent] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await digestAPI.submit(form);
      setSent(res.data);
      setOpen(false);
    } catch (err) {
      setError(err?.response?.data?.detail || "The desk could not receive that. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      data-testid="submit-story"
      className={compact
        ? "mt-3 rounded-xl border border-dashed border-zinc-300 bg-stone-50 px-3.5 py-2.5"
        : "mt-4 rounded-2xl border border-dashed border-zinc-300 bg-stone-50 p-4"}
    >
      <div className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.14em] text-zinc-500">
        <PenLine size={13} aria-hidden="true" />
        Write for a desk
      </div>

      {sent ? (
        <div className="mt-1.5 text-[13px] text-zinc-700">
          <p className="font-semibold">Received — the desk is reading.</p>
          <p className="mt-1 text-zinc-500">
            Accepted stories earn 50 points, a byline, and the desk&apos;s editing.
            Watch your inbox for the verdict.
          </p>
        </div>
      ) : !open ? (
        <>
          <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-600">
            Got a trade story worth telling? The desks pay in points and a byline —
            accepted stories are edited, credited and published to the network.
          </p>
          {token ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="mt-2.5 rounded-xl bg-zinc-900 px-3.5 py-2 text-[13px] font-semibold text-white"
            >
              Submit your story
            </button>
          ) : (
            <p className="mt-2 text-[12.5px] text-zinc-500">
              <Link to="/auth" className="font-semibold text-emerald-700">
                Sign in
              </Link>{" "}
              to submit.
            </p>
          )}
        </>
      ) : (
        <form onSubmit={submit} className="mt-2.5 grid gap-2.5">
          <Select
            label="Desk"
            value={form.desk}
            onChange={(e) => setForm({ ...form, desk: e.target.value })}
            options={DESKS}
          />
          <Input
            label="Title"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="What happened, in one line"
            minLength={8}
            required
          />
          <label className="text-xs font-medium text-zinc-600">
            Your story
            <textarea
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              rows={4}
              minLength={40}
              maxLength={4000}
              required
              placeholder="Tell it plainly — numbers and names of shops help the desk see it."
              className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-[13px] text-zinc-800 outline-none focus:border-zinc-500"
            />
          </label>
          {error && <p className="text-[12px] text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-emerald-700 px-3.5 py-2 text-[13px] font-semibold text-white disabled:opacity-60"
            >
              {busy ? "Sending…" : "Send to the desk"}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-xl border border-stone-300 px-3.5 py-2 text-[13px] font-medium text-zinc-600"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
