// The whole page form, as data. Kept apart from the screen so it can be tested.
//
// One form, one save: the editor holds every field a page has, and this file
// says what the server is sent. Blank text is sent as blank (the server stores
// it as none), a pin travels only when it was moved here, and the form's
// comparable shape is fixed so "is there anything to save?" is one string
// comparison.
import { ABOUT_MAX, TAGLINE_MAX } from "./pageEditorRules";
import { hoursToPayload, weekFromHours } from "@/lib/businessHours";
import { MAX_TAG_LENGTH, MAX_TAGS } from "@/config/businessCategories";

const text = (value) => (value == null ? "" : String(value));

/** A page as the server returns it → the form. */
export function pageFormFromPage(page = {}) {
  const categories = Array.isArray(page.categories) ? page.categories.filter(Boolean) : [];
  const category = page.category || categories[0] || "";
  return {
    display_name: text(page.display_name || page.name),
    tagline: text(page.tagline),
    about: text(page.about || page.description),
    category,
    // Kept so a page that already answers to more than one name keeps them.
    categories: categories.length ? categories : category ? [category] : [],
    tags: Array.isArray(page.tags) ? [...page.tags] : [],
    phone: text(page.phone),
    whatsapp: text(page.whatsapp),
    website: text(page.website),
    location: text(page.location),
    county: text(page.county),
    town: text(page.town),
    estate: text(page.estate),
    latitude: page.latitude ?? null,
    longitude: page.longitude ?? null,
    // Only sent when the pin was moved in this session.
    pin_changed: false,
    hours: weekFromHours(page.hours),
    status: page.status || "published",
    preset: page.preset || "service",
    show_whatsapp: !!page.show_whatsapp,
    show_offers: page.show_offers !== false,
    show_hours: page.show_hours !== false,
    show_credentials: page.show_credentials !== false,
    payment_type: text(page.payment_type),
    payment_number: text(page.payment_number),
    payment_account: text(page.payment_account),
  };
}

/** The form → what the server is sent. */
export function pageFormPayload(form = {}) {
  const category = text(form.category).trim();
  const rest = (form.categories || []).filter(
    (name) => name && name.trim().toLowerCase() !== category.toLowerCase(),
  );
  const body = {
    name: text(form.display_name).trim(),
    tagline: text(form.tagline).trim(),
    about: text(form.about).trim(),
    category: category || null,
    // The niche always leads the list; anything the page already answered to follows.
    categories: (category ? [category, ...rest] : rest).slice(0, 12),
    tags: (form.tags || []).map((tag) => text(tag).trim()).filter(Boolean),
    phone: text(form.phone).trim(),
    whatsapp: text(form.whatsapp).trim(),
    website: text(form.website).trim(),
    location: text(form.location).trim(),
    county: text(form.county).trim(),
    town: text(form.town).trim(),
    estate: text(form.estate).trim(),
    hours: hoursToPayload(form.hours),
    status: form.status || "published",
    preset: form.preset || "service",
    show_whatsapp: !!form.show_whatsapp,
    show_offers: !!form.show_offers,
    show_hours: !!form.show_hours,
    show_credentials: !!form.show_credentials,
    payment_type: form.payment_type || null,
    payment_number: form.payment_number || null,
    payment_account: form.payment_account || null,
  };
  if (form.pin_changed) {
    body.latitude = form.latitude ?? null;
    body.longitude = form.longitude ?? null;
  }
  return body;
}

/** The comparable part of the form. Key order is fixed by construction. */
export function formSnapshot(form) {
  if (!form) return "";
  return JSON.stringify({
    display_name: form.display_name, tagline: form.tagline, about: form.about,
    category: form.category, categories: form.categories, tags: form.tags,
    phone: form.phone, whatsapp: form.whatsapp, website: form.website,
    location: form.location, county: form.county, town: form.town, estate: form.estate,
    latitude: form.latitude, longitude: form.longitude, hours: form.hours,
    status: form.status, preset: form.preset, show_whatsapp: form.show_whatsapp,
    show_offers: form.show_offers, show_hours: form.show_hours,
    show_credentials: form.show_credentials,
    payment_type: form.payment_type, payment_number: form.payment_number,
    payment_account: form.payment_account,
  });
}

const WEBSITE = /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i;

/** A message for the first problem, or null. */
export function validatePageForm(form = {}) {
  if (!text(form.display_name).trim()) return "Give the page a business name.";
  if (text(form.tagline).trim().length > TAGLINE_MAX) return `The tagline is longer than ${TAGLINE_MAX} characters.`;
  if (text(form.about).trim().length > ABOUT_MAX) return `The description is longer than ${ABOUT_MAX} characters.`;
  const website = text(form.website).trim();
  if (website && !WEBSITE.test(website)) return "Enter a web address such as example.co.ke.";
  if ((form.tags || []).length > MAX_TAGS) return `Up to ${MAX_TAGS} tags.`;
  if ((form.tags || []).some((tag) => text(tag).trim().length > MAX_TAG_LENGTH)) {
    return `A tag cannot be longer than ${MAX_TAG_LENGTH} characters.`;
  }
  return null;
}

/** Add a tag the way a person types one: trimmed, de-duplicated, capped. */
export function addTag(tags, raw) {
  const tag = text(raw).replace(/\s+/g, " ").trim();
  if (!tag) return { tags, problem: null };
  if (tag.length > MAX_TAG_LENGTH) return { tags, problem: `A tag cannot be longer than ${MAX_TAG_LENGTH} characters.` };
  if ((tags || []).some((existing) => existing.toLowerCase() === tag.toLowerCase())) return { tags, problem: null };
  if ((tags || []).length >= MAX_TAGS) return { tags, problem: `Up to ${MAX_TAGS} tags.` };
  return { tags: [...(tags || []), tag], problem: null };
}

/** The categories a page is found under once its niche is chosen. */
export function withNiche(categories, niche) {
  const name = text(niche).trim();
  const rest = (categories || []).filter((value) => value.toLowerCase() !== name.toLowerCase());
  return name ? [name, ...rest] : rest;
}
