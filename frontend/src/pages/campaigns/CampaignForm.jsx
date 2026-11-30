import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { Platforms, splitTags } from "@/pages/creators/profileFields";

const empty = { title: "", brief: "", location: "", budget_kes: "", deadline: "", objective: "", product: "", audience: "", niches: "", deliverables: "", platforms: [] };

export default function CampaignForm({ enabled, busy, onCreate }) {
  const [form, setForm] = useState(empty);
  const { hash } = useLocation();
  const headingRef = useRef(null);
  // The board loads before this editor mounts. A native hash jump alone can
  // miss it. Focus the heading (not an input that opens the phone keyboard).
  useEffect(() => {
    const heading = headingRef.current;
    if (hash !== "#campaign-editor" || !heading) return;
    const reveal = () => {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView?.({ block: "start", behavior: "instant" });
    };
    const splashGate = heading.closest("[inert]");
    if (!splashGate) {
      reveal();
      return;
    }
    // On a bookmarked cold start the form can load behind the splash. An
    // inert heading cannot take focus; wait for that attribute to be removed.
    const observer = new MutationObserver(() => {
      if (splashGate.hasAttribute("inert")) return;
      observer.disconnect();
      reveal();
    });
    observer.observe(splashGate, { attributes: true, attributeFilter: ["inert"] });
    return () => observer.disconnect();
  }, [hash]);
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }) });
  const submit = async (event) => {
    event.preventDefault();
    const body = { title: form.title, brief: form.brief, location: form.location, budget_kes: Number(form.budget_kes) };
    if (enabled) {
      body.requirements = { objective: form.objective, product: form.product, audience: form.audience, deliverables: form.deliverables, niches: splitTags(form.niches), platforms: form.platforms };
      body.deadline = form.deadline;
    }
    if (await onCreate(body)) setForm(empty);
  };
  return <Card as="section" className="space-y-3" id="campaign-editor" aria-labelledby="campaign-editor-title">
    <h2 ref={headingRef} id="campaign-editor-title" tabIndex={-1} className="ds-focus scroll-mt-24 text-lg font-bold">Post a campaign</h2>
    <p className="text-sm text-ink-3">The brief and budget are visible to members. Keep private information out of the brief.</p>
    <form className="space-y-3" onSubmit={submit}>
      <Input label="Campaign title" required maxLength={160} {...bind("title")} />
      <Textarea label="What do you need?" placeholder="Describe the campaign and creative direction" required maxLength={2000} {...bind("brief")} />
      {enabled && <><Input label="Campaign objective" placeholder="e.g. Bring ten first-time paying diners to our restaurant" required maxLength={160} {...bind("objective")} /><div className="grid gap-3 sm:grid-cols-2"><Input label="Product or service" required maxLength={160} {...bind("product")} />
        <Input label="Target audience" required maxLength={160} {...bind("audience")} /></div>
        <Textarea label="Required deliverables" placeholder="e.g. Deliver a menu video showing the offer, price and how to buy" required maxLength={2000} {...bind("deliverables")} />
        <Input label="Preferred creator niches" placeholder="e.g. food, lifestyle" {...bind("niches")} />
        <Platforms values={form.platforms} onChange={(platforms) => setForm({ ...form, platforms })} /></>}
      <div className="grid gap-3 sm:grid-cols-2"><Input label="Location or online" placeholder="e.g. Nairobi or Nationwide" required maxLength={160} {...bind("location")} />
        <Input label="Budget (KES)" type="number" min="1" max="100000000" step="1" required {...bind("budget_kes")} />
        {enabled && <Input label="Campaign delivery deadline" type="date" required hint="End of day, Nairobi time. No new proposals or bookings after this date." {...bind("deadline")} />}</div>
      <Button type="submit" disabled={busy}>Post campaign</Button>
    </form></Card>;
}
