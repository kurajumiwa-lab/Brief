import { useState } from "react";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import Button from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";
import { ACTIVITY_TYPES, EVENT_TYPES } from "@/config/constants";
import { useEventStore } from "@/stores/eventStore";
import { apiError } from "@/lib/api";
import { splitList } from "@/lib/utils";
import { Check } from "./GroupForm";

const toISO = (local) => (local ? new Date(local).toISOString() : null);

export const PAYMENT_OPTIONS = [
  { value: "", label: "No payment (free)" },
  { value: "CASH", label: "Cash to the organiser" },
  { value: "TILL", label: "M-Pesa Buy Goods Till" },
  { value: "PAYBILL", label: "M-Pesa Paybill" },
  { value: "POCHI", label: "M-Pesa Pochi" },
  { value: "SEND_MONEY", label: "M-Pesa Send Money" },
];

export default function EventForm({ onDone, onCancel, groups = [], lists = [] }) {
  const create = useEventStore((s) => s.create);
  const [form, setForm] = useState({
    title: "", description: "", event_type: "networking", start_date: "", end_date: "", location: "", is_virtual: false,
    meeting_point: "", departure_time: "", inclusions: "", checklist: "", payment_method: "", payment_number: "", payment_account: "", payment_recipient_name: "", hold_ttl_minutes: "120",
    max_vendors: "", entry_fee: "", required_categories: "", other_requirements: "", group_id: "", vendor_list_id: "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return toast.error("Give the event a title");
    if (!form.start_date || !form.end_date) return toast.error("Start and end are required");
    if (new Date(form.end_date) < new Date(form.start_date)) return toast.error("It can't end before it starts");
    const fee = form.entry_fee === "" ? 0 : Number(form.entry_fee);
    if (!Number.isFinite(fee) || fee < 0) return toast.error("Enter the entry fee as a number, or leave it empty for free");
    if (fee > 0 && !form.payment_method) {
      return toast.error("Add how guests pay you — Till, Paybill, phone, or cash to you");
    }
    if (fee > 0 && form.payment_method !== "CASH" && !form.payment_number.trim()) {
      return toast.error("Enter the Till, Paybill or phone number guests should pay");
    }
    if (fee <= 0 && form.payment_method) {
      return toast.error("Set an entry fee, or choose the free option");
    }
    setBusy(true);
    try {
      const vendor_requirements = {};
      const cats = splitList(form.required_categories);
      const other = splitList(form.other_requirements);
      if (cats.length) vendor_requirements.categories = cats;
      if (other.length) vendor_requirements.other = other;
      const payload = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        event_type: form.event_type,
        start_date: toISO(form.start_date),
        end_date: toISO(form.end_date),
        location: form.location.trim() || null,
        is_virtual: form.is_virtual,
        entry_fee: form.entry_fee === "" ? 0 : Number(form.entry_fee),
        meeting_point: form.meeting_point || null, departure_time: form.departure_time || null, inclusions: splitList(form.inclusions), checklist: splitList(form.checklist),
        payment_method: form.payment_method || null,
        payment_number: form.payment_method && form.payment_method !== "CASH" ? form.payment_number.trim() : null,
        payment_account: form.payment_method === "PAYBILL" ? form.payment_account.trim() || null : null,
        payment_recipient_name: form.payment_recipient_name.trim() || null,
        hold_ttl_minutes: Number(form.hold_ttl_minutes),
        vendor_requirements,
        group_id: form.group_id || null,
        vendor_list_id: form.vendor_list_id || null,
      };
      if (form.max_vendors !== "") payload.max_vendors = Number(form.max_vendors); // API default is 50
      const ev = await create(payload);
      toast.success(`${ev.title} is on the calendar`);
      onDone?.(ev);
    } catch (err) {
      toast.error(apiError(err, "Couldn't create the event"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Input label="Title" required value={form.title} onChange={set("title")} placeholder={ACTIVITY_TYPES.some((t) => t.value === form.event_type) ? "Friday dinner, six seats" : "Saturday farm-gate sourcing run — Kinangop"} />
      <Textarea label="Details" value={form.description} onChange={set("description")} rows={2} />
      <div className="grid sm:grid-cols-2 gap-3">
        {/* One question first ("is this trade or is it an evening?"), then only
            that half's types — so a dinner date is not buried under 13 trade
            categories in the same long list. */}
        <Select
          label="Kind"
          value={form.event_type && ACTIVITY_TYPES.some((t) => t.value === form.event_type) ? "activity" : "market"}
          onChange={(e) => {
            const next = e.target.value;
            set("event_type")({ target: { value: next === "activity" ? ACTIVITY_TYPES[0].value : "networking" } });
          }}
          options={[{ value: "market", label: "Marketplace event" }, { value: "activity", label: "Activity — meeting people" }]}
        />
        <Select
          label="Type"
          value={form.event_type}
          onChange={set("event_type")}
          options={ACTIVITY_TYPES.some((t) => t.value === form.event_type) ? ACTIVITY_TYPES : EVENT_TYPES.filter((t) => t.group !== "activity")}
        />
        <Input label="Location" value={form.location} onChange={set("location")} placeholder="Kinangop, Nyandarua" disabled={form.is_virtual} />
        <Input label="Starts" type="datetime-local" required value={form.start_date} onChange={set("start_date")} />
        <Input label="Ends" type="datetime-local" required value={form.end_date} onChange={set("end_date")} min={form.start_date || undefined} />
        <Input label="Max businesses" type="number" min="1" value={form.max_vendors} onChange={set("max_vendors")} placeholder="50" />
      </div>

      <section className="rounded-xl border border-edge-1 bg-surface-1 p-4" aria-labelledby="event-payment-heading">
        <h3 id="event-payment-heading" className="text-sm font-semibold text-ink-1">Tickets &amp; payment</h3>
        <p className="mt-0.5 text-micro leading-relaxed text-ink-4">
          Money goes directly to you. Wasta never collects or holds it, and a
          guest's pass only unlocks when you confirm the payment (or the cash).
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Input label="Entry fee" type="number" min="0" step="any" prefix="KES" value={form.entry_fee} onChange={set("entry_fee")} placeholder="0" />
          <Select label="How guests pay you" value={form.payment_method} onChange={set("payment_method")} options={PAYMENT_OPTIONS} />
        </div>
        {form.payment_method === "CASH" && (
          <p className="mt-2 rounded-lg bg-surface-2 p-2 text-micro text-ink-3">
            Cash bookings hold a seat until you mark the cash received in your Inbox.
            No M-Pesa note is needed.
          </p>
        )}
        {form.payment_method && form.payment_method !== "CASH" && (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Input
              label={form.payment_method === "PAYBILL" ? "Paybill number" : form.payment_method === "TILL" ? "Till number" : "M-Pesa phone number"}
              required
              inputMode="numeric"
              value={form.payment_number}
              onChange={set("payment_number")}
            />
            {form.payment_method === "PAYBILL" && (
              <Input label="Account reference" value={form.payment_account} onChange={set("payment_account")} placeholder="e.g. WORKSHOP" />
            )}
            <Input label="Recipient name (shown to guests)" value={form.payment_recipient_name} onChange={set("payment_recipient_name")} />
            <Input label="Hold minutes before an unpaid seat is released" type="number" min="5" max="10080" value={form.hold_ttl_minutes} onChange={set("hold_ttl_minutes")} />
          </div>
        )}
        {Number(form.entry_fee || 0) > 0 && !form.payment_method && (
          <p role="alert" className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
            A priced event needs a payment method. Choose Till, Paybill, phone, or cash.
          </p>
        )}
      </section>
      <div className="grid sm:grid-cols-2 gap-3">
        <Input label="Meeting point" value={form.meeting_point} onChange={set("meeting_point")} />
        <Input label="Departure time" value={form.departure_time} onChange={set("departure_time")} placeholder="06:30 AM" />
        <Input label="Inclusions" value={form.inclusions} onChange={set("inclusions")} placeholder="Transport, water" />
        <Input label="Checklist" value={form.checklist} onChange={set("checklist")} placeholder="ID, hiking shoes" />
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <Input label="Required categories" value={form.required_categories} onChange={set("required_categories")} placeholder="vegetables, fruit" hint="Only businesses trading these can register" />
        <Input label="Other requirements" value={form.other_requirements} onChange={set("other_requirements")} placeholder="own transport, KRA PIN" hint="Shown to businesses, not enforced" />
      </div>
      {(groups.length > 0 || lists.length > 0) && (
        <div className="grid sm:grid-cols-2 gap-3">
          {groups.length > 0 && <Select label="Limit to a group" value={form.group_id} onChange={set("group_id")} placeholder="Open to the network" options={groups.map((g) => ({ value: g.id, label: g.name }))} />}
          {lists.length > 0 && <Select label="Limit to a business list" value={form.vendor_list_id} onChange={set("vendor_list_id")} placeholder="Any business" options={lists.map((l) => ({ value: l.id, label: l.name }))} />}
        </div>
      )}
      <Check checked={form.is_virtual} onChange={set("is_virtual")} label="Virtual event" hint="No physical location" />
      <div className="flex justify-end gap-2 pt-1">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={busy}>
          Create event
        </Button>
      </div>
    </form>
  );
}
