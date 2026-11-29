import { useState } from "react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { grabHubAPI } from "@/lib/grabHubApi";
import { goals, kes, useWrite } from "./shared";

const empty = {
  title: "",
  goal: "",
  instructions: "",
  area: "",
  price_kes: "",
  reward_kes: "",
  places: "10",
  days: "14",
};
const examples = [
  {
    name: "Retail · paid sale",
    fields: { title: "Fitted screen protector", goal: "sale", price_kes: "600", reward_kes: "60" },
  },
  {
    name: "Salon · first customer",
    fields: { title: "Wash and style", goal: "new_customer", price_kes: "800", reward_kes: "80" },
  },
];

export default function PublishOffer({ onPublished }) {
  const [form, setForm] = useState(empty);
  const { run, error, busy } = useWrite();
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const submit = (event) => {
    event.preventDefault();
    run(async () => {
      const body = { ...form };
      for (const key of ["price_kes", "reward_kes", "places", "days"]) body[key] = Number(form[key]);
      const { data } = await grabHubAPI.publish(body);
      onPublished(data.id);
    });
  };
  return (
    <Card className="space-y-4">
      <div>
        <p className="eyebrow">Merchant desk</p>
        <h2 className="mt-1 text-xl font-bold">Publish a counter offer</h2>
        <p className="mt-1 text-sm text-ink-3">
          Choose one item or service at one final price. A reward applies to a completed purchase, never a
          lead or a video view.
        </p>
      </div>
      <div className="rounded-xl bg-surface-2 p-3">
        <p className="mb-2 text-xs font-semibold">Try an editable example · not a recommended market price</p>
        <div className="flex flex-wrap gap-2">
          {examples.map((ex) => (
            <Button
              key={ex.name}
              size="sm"
              variant="secondary"
              onClick={() => setForm({ ...form, ...ex.fields })}
            >
              {ex.name}
            </Button>
          ))}
        </div>
      </div>
      <form onSubmit={submit} className="space-y-3">
        <Select
          required
          label="What earns a referral reward?"
          placeholder="Choose a paid outcome"
          options={goals}
          {...bind("goal")}
        />
        <Input
          required
          minLength={3}
          maxLength={120}
          label="Item or service"
          placeholder="e.g. Fitted screen protector"
          {...bind("title")}
        />
        <Input
          required
          minLength={2}
          maxLength={100}
          label="Town and area"
          placeholder="e.g. Kisumu CBD"
          {...bind("area")}
        />
        <Textarea
          required
          minLength={8}
          maxLength={600}
          label="Where and how to buy"
          hint="These instructions and your business name will be public. Use a shop landmark and opening hours, not personal details."
          {...bind("instructions")}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            required
            label="Final selling price (KES)"
            type="number"
            min="2"
            max="1000000"
            step="1"
            {...bind("price_kes")}
          />
          <Input
            required
            label="Reward per result (KES)"
            type="number"
            min="1"
            max={form.price_kes ? Number(form.price_kes) - 1 : 999999}
            step="1"
            {...bind("reward_kes")}
          />
          <Input
            required
            label="Maximum paid tickets"
            type="number"
            min="1"
            max="100"
            step="1"
            {...bind("places")}
          />
          <Input
            required
            label="Offer duration (days)"
            type="number"
            min="1"
            max="30"
            step="1"
            {...bind("days")}
          />
        </div>
        {Number(form.places) > 0 && Number(form.reward_kes) > 0 && (
          <p className="rounded-xl bg-brand-50 p-3 text-sm dark:bg-brand-500/10">
            <strong>Referral budget ceiling: {kes(Number(form.places) * Number(form.reward_kes))}.</strong>{" "}
            You pay referrers directly. Reversals do not reopen places. Check that the reward fits your
            margin.
          </p>
        )}
        <p className="text-xs text-ink-3">
          Published terms are fixed. Close an offer and publish another if the price changes. Keep a numbered
          order book. Only choose first paying customer if you can check purchase history reliably; otherwise
          choose paid sale.
        </p>
        {error && (
          <p role="alert" className="text-sm">
            {error}
          </p>
        )}
        <Button loading={busy} type="submit">
          Publish public offer
        </Button>
      </form>
    </Card>
  );
}
