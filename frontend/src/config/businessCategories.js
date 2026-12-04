import {
  Armchair, Briefcase, CalendarDays, Hammer, KeyRound, Scissors, Shirt, Smartphone, SprayCan, Store, Utensils,
} from "lucide-react";

/**
 * WHAT A BUSINESS PAGE CAN BE FOUND UNDER.
 *
 * Categories are the doors a visitor opens; tags are the words they type. The
 * ten categories are the ones the directory leads with. A page may name a
 * category that is not one of the ten — an older page already does — and the
 * editor keeps it as typed instead of forcing it into a list it does not fit.
 *
 * Nothing here is a claim about a business. A category is the owner's choice
 * and a tag is the owner's word.
 */

export const BUSINESS_CATEGORIES = [
  { name: "Restaurants", Icon: Utensils },
  { name: "Furniture", Icon: Armchair },
  { name: "Fashion", Icon: Shirt },
  { name: "Beauty & Spa", Icon: Scissors },
  { name: "Cleaning", Icon: SprayCan },
  { name: "Construction", Icon: Hammer },
  { name: "Electronics", Icon: Smartphone },
  { name: "Professional services", Icon: Briefcase },
  { name: "Rentals", Icon: KeyRound },
  { name: "Events", Icon: CalendarDays },
];

export const SUGGESTED_TAGS = [
  "Affordable",
  "Home delivery",
  "Same-day service",
  "Local business",
  "Premium",
  "24 hours",
];

export const MAX_TAGS = 12;
export const MAX_TAG_LENGTH = 40;

/**
 * draft — only its owner can see it. published — listed and public.
 * unpublished — not listed; the direct link still works.
 */
export const PAGE_STATUSES = [
  {
    value: "draft",
    label: "Draft",
    meaning: "Only you can see this page. Use it while you add photographs and details.",
  },
  {
    value: "published",
    label: "Published",
    meaning: "Live at its link and listed in the business directory.",
  },
  {
    value: "unpublished",
    label: "Unpublished",
    meaning: "Not listed in the directory. The direct link still opens the page.",
  },
];

const ICONS = new Map(BUSINESS_CATEGORIES.map((entry) => [entry.name.toLowerCase(), entry.Icon]));

/** The icon for a category, or a shopfront for one outside the list. */
export function categoryIcon(name) {
  return ICONS.get(String(name || "").trim().toLowerCase()) || Store;
}

export const isListedCategory = (name) => ICONS.has(String(name || "").trim().toLowerCase());
