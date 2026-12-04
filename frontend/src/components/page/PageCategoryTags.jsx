import { useState } from "react";
import { X } from "lucide-react";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";
import {
  BUSINESS_CATEGORIES, MAX_TAGS, SUGGESTED_TAGS, isListedCategory,
} from "@/config/businessCategories";
import { addTag } from "@/pages/page/pageFormRules";

/**
 * WHAT A PAGE IS FOUND UNDER — one category, and the owner's own words.
 *
 * The category is the door a customer opens, so it is a choice from a list
 * rather than a blank box; "Other" keeps a page that does not fit the ten
 * without forcing it to lie. Tags are free: the suggestions are a starting
 * point, not a limit.
 */

export function PageCategoryField({ value = "", onChange }) {
  const other = !isListedCategory(value);
  return (
    <div className="space-y-2">
      <div role="group" aria-label="Business category" className="flex flex-wrap gap-1.5">
        {BUSINESS_CATEGORIES.map(({ name, Icon }) => (
          <button
            key={name}
            type="button"
            aria-pressed={value.trim().toLowerCase() === name.toLowerCase()}
            onClick={() => onChange(name)}
            className="inline-flex items-center gap-1.5 rounded-full border border-edge-2 px-3 py-1.5 text-2xs font-bold text-ink-3 transition-colors hover:border-edge-3 hover:text-ink-1 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white"
          >
            <Icon size={13} aria-hidden="true" />
            {name}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={other}
          onClick={() => onChange("")}
          className="rounded-full border border-edge-2 px-3 py-1.5 text-2xs font-bold text-ink-3 transition-colors hover:border-edge-3 hover:text-ink-1 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white"
        >
          Other
        </button>
      </div>
      {other && (
        <Input
          label="Category"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={100}
          placeholder="e.g. Tailoring"
          hint="A page is listed in the directory only once it has a category, a description and a photograph."
        />
      )}
    </div>
  );
}

export function PageTagsField({ tags = [], onChange }) {
  const [draft, setDraft] = useState("");

  const add = (raw) => {
    const result = addTag(tags, raw);
    if (result.problem) {
      toast.error(result.problem);
      return;
    }
    onChange(result.tags);
    setDraft("");
  };
  const remove = (tag) => onChange(tags.filter((chosen) => chosen.toLowerCase() !== tag.toLowerCase()));
  const has = (tag) => tags.some((chosen) => chosen.toLowerCase() === tag.toLowerCase());

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Suggested tags" className="flex flex-wrap gap-1.5">
        {SUGGESTED_TAGS.map((tag) => (
          <button
            key={tag}
            type="button"
            aria-pressed={has(tag)}
            onClick={() => (has(tag) ? remove(tag) : add(tag))}
            className="rounded-full bg-surface-2 px-2.5 py-1 text-micro font-semibold text-ink-3 transition-colors hover:text-ink-1 aria-pressed:bg-brand-50 aria-pressed:text-brand-700 dark:aria-pressed:bg-brand-500/15 dark:aria-pressed:text-brand-300"
          >
            {tag}
          </button>
        ))}
      </div>

      <div className="flex items-end gap-2">
        <Input
          label="Add a tag"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              add(draft);
            }
          }}
          maxLength={40}
          placeholder="e.g. Free quotes"
          hint={`${tags.length} of ${MAX_TAGS}. Press Enter to add it.`}
          wrapperClassName="min-w-0 flex-1"
        />
        <Button type="button" variant="secondary" onClick={() => add(draft)} disabled={!draft.trim()}>
          Add
        </Button>
      </div>

      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Tags on this page">
          {tags.map((tag) => (
            <li
              key={tag}
              className="inline-flex items-center gap-1 rounded-full border border-edge-2 bg-surface-1 px-2.5 py-1 text-micro font-semibold text-ink-2"
            >
              {tag}
              <button
                type="button"
                onClick={() => remove(tag)}
                aria-label={`Remove tag ${tag}`}
                className="rounded-full p-0.5 text-ink-4 hover:bg-surface-2 hover:text-ink-1"
              >
                <X size={11} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
