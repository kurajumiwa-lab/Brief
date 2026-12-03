import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Search, UserPlus, Users } from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { toast } from "@/components/ui/Toast";
import { apiError, eventAPI } from "@/lib/api";

/**
 * INVITE FROM YOUR NETWORK.
 *
 * "Let the invite be dynamic from network made on the platform." So this panel
 * never asks for an email list or a phone book. It shows people the host can
 * already be said to know — connections first, then people in the same niche —
 * and it prints the reason next to each one, because a guest list built from
 * unexplained names is how a directory gets built by accident.
 *
 * A handle can be typed, and that is deliberate: the person you met at the gym
 * who joined last week is exactly who you want to invite. Typing an email or a
 * phone number is not offered, and the server would refuse it.
 *
 * Every row states one thing only: why they are on the list. Then: Invite, or
 * Invited. Nothing else competes with it.
 */
const REASON_ORDER = { connection: 0, niche: 1, handle: 2 };

export default function InvitePanel({ eventId, onInvited }) {
  const [people, setPeople] = useState([]);
  const [term, setTerm] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [invited, setInvited] = useState(new Set());
  const [message, setMessage] = useState("");

  const load = useCallback(async (search = "") => {
    setLoading(true);
    try {
      const { data } = await eventAPI.inviteCandidates(search);
      setPeople(data.people || []);
    } catch (err) {
      toast.error(apiError(err, "Could not load your network just now."));
      setPeople([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => load(term.trim().startsWith("@") ? term.trim().slice(1) : term.trim()), 250);
    return () => clearTimeout(timer);
  }, [term, load]);

  useEffect(() => {
    if (!eventId) return;
    eventAPI.invites(eventId)
      .then(({ data }) => setInvited(new Set((data.invites || []).map((row) => row.invitee.handle))))
      .catch(() => {});
  }, [eventId]);

  const ordered = useMemo(
    () => [...people].sort((a, b) => (REASON_ORDER[a.reason] ?? 9) - (REASON_ORDER[b.reason] ?? 9)),
    [people],
  );

  const invite = async (person) => {
    setBusy(person.vendor_id);
    try {
      await eventAPI.invite(eventId, person.vendor_id, message.trim() || undefined);
      setInvited((prev) => new Set(prev).add(person.handle));
      onInvited?.(person);
      toast.success(`${person.name} was invited.`);
    } catch (err) {
      toast.error(apiError(err, "That invitation could not be sent."));
    } finally {
      setBusy("");
    }
  };

  return (
    <section aria-labelledby="invite-heading" className="space-y-3" data-testid="invite-panel">
      <div>
        <h3 id="invite-heading" className="flex items-center gap-1.5 text-sm font-extrabold text-ink-1">
          <Users size={15} aria-hidden="true" />
          Invite from your network
        </h3>
        <p className="mt-0.5 text-2xs leading-relaxed text-ink-3">
          People you are connected to and people in your niche. An invite is a record with a reason —
          never an imported address book, and never a phone-number lookup.
        </p>
      </div>

      <Input
        label="Find someone"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        placeholder="Search your connections, or type @handle"
        icon={Search}
      />
      <Input
        label="Add a note (optional)"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Bring a cue — table's booked for 7."
        maxLength={300}
      />

      {loading ? (
        <p className="text-2xs text-ink-4">Looking through your network…</p>
      ) : ordered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-edge-2 bg-surface-0 px-3 py-4">
          <p className="text-xs font-bold text-ink-1">Nobody to invite yet</p>
          <p className="mt-1 text-2xs leading-relaxed text-ink-3">
            Connect with people you trade with, or set a niche on your Page — then they appear here
            with the reason you know them. You can also type a @handle for someone you met outside Wasta.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-edge-1 rounded-xl border border-edge-1 bg-surface-1">
          {ordered.map((person) => {
            const done = invited.has(person.handle);
            return (
              <li key={person.vendor_id} className="flex items-center gap-3 p-2.5" data-testid="invite-candidate">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-2xs font-extrabold text-ink-3">
                  {(person.name || "?")[0].toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink-1">{person.name}</span>
                  {/* One line, and it is the REASON. */}
                  <span className={`block truncate text-2xs font-semibold ${person.reason === "connection" ? "text-brand-700 dark:text-brand-300" : "text-ink-4"}`}>
                    {person.reason_label} · @{person.handle}
                  </span>
                </span>
                {done ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-2xs font-bold text-brand-700 dark:text-brand-300">
                    <Check size={12} aria-hidden="true" /> Invited
                  </span>
                ) : (
                  <Button
                    size="xs"
                    variant="secondary"
                    icon={UserPlus}
                    disabled={busy === person.vendor_id}
                    onClick={() => invite(person)}
                  >
                    Invite
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
