import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { cn } from "@/lib/utils";

export const PLATFORMS = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", facebook: "Facebook", linkedin: "LinkedIn", other: "Other" };
export const splitTags = (text) => [...new Set(text.split(",").map((v) => v.trim().toLowerCase()).filter(Boolean))];
export function profileForm(profile = {}) {
  return { city: profile.city || "", niches: (profile.niches || []).join(", "), platforms: profile.platforms || [],
    languages: (profile.languages || []).join(", "), available: profile.available ?? true,
    is_listed: profile.is_listed ?? false, audience_description: profile.audience_description || "", booking_terms: profile.booking_terms || "" };
}

export function Platforms({ values, onChange }) {
  return <fieldset><legend className="text-xs font-semibold text-ink-2 mb-2">Platforms</legend>
    <div className="flex flex-wrap gap-2">{Object.entries(PLATFORMS).map(([key, label]) => (
      <button key={key} type="button" aria-pressed={values.includes(key)} onClick={() => onChange(values.includes(key) ? values.filter((v) => v !== key) : [...values, key])}
        className={cn("rounded-full border px-3 py-1.5 text-xs font-semibold", values.includes(key) ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/15 dark:text-brand-300" : "border-edge-2 text-ink-3")}>
        {label}
      </button>))}</div></fieldset>;
}

export function CreatorFields({ value, onChange }) {
  const field = (key) => ({ value: value[key], onChange: (e) => onChange({ ...value, [key]: e.target.value }) });
  return <div className="space-y-3 border-t border-edge-1 pt-4">
    <h3 className="text-sm font-semibold text-ink-1">Creator profile</h3>
    <div className="grid gap-3 sm:grid-cols-2">
      <Input label="City or base" maxLength={100} placeholder="e.g. Nairobi" {...field("city")} />
      <Input label="Niches (comma-separated)" placeholder="e.g. food, lifestyle" {...field("niches")} />
      <Input label="Languages (comma-separated)" placeholder="e.g. Kiswahili, English" {...field("languages")} />
      <Input label="Audience description (self-reported)" maxLength={300} placeholder="e.g. Home cooks in Kenya" {...field("audience_description")} />
    </div>
    <Platforms values={value.platforms} onChange={(platforms) => onChange({ ...value, platforms })} />
    <Textarea label="Booking preferences and terms" maxLength={1500} placeholder="Lead time, minimum booking, usage and advertising rights, cancellation terms…" {...field("booking_terms")} />
    <label className="flex items-start gap-2 text-xs text-ink-2"><input type="checkbox" checked={value.available} onChange={(e) => onChange({ ...value, available: e.target.checked })} />Available for collaborations</label>
    <label className="flex items-start gap-2 text-xs text-ink-2"><input type="checkbox" checked={value.is_listed} onChange={(e) => onChange({ ...value, is_listed: e.target.checked })} />List my public card in creator discovery and allow campaign invitations</label>
    <p className="text-xs text-ink-4">Discovery needs a city, a niche and an active package. A private or unavailable card won’t be listed. Platform names are self-reported, not connected accounts.</p>
  </div>;
}
