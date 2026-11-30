import { createStore, delMany, get, promisifyRequest, setMany } from "idb-keyval";
import editions from "@/content/marketingDecks.json";

export const TOPICS = {
  article: { label: "Niche article", filter: "Articles" },
  spec: { label: "Product specification", filter: "Specs" },
  feature: { label: "Marketing feature", filter: "Features" },
};

export const EDITIONS = editions.map((edition) => {
  const base = `/marketing-decks/${edition.id}/`;
  const slides = edition.slides.map((slide) => ({ ...slide, image: base + slide.image }));
  return { ...edition, slides, count: slides.length, cover: slides[0].image,
    original: `${base}deck.pptx`, filename: `wasta-${edition.id}.pptx` };
});

// This is a personal shelf, not public media storage. Compound keys isolate members
// on a shared device. Home reads covers only; the original is loaded on opening a deck.
const store = createStore("wasta-marketing-decks-v1", "library");
function owner(accountId) {
  if (!accountId) throw new Error("Sign in before adding a deck.");
  return String(accountId);
}

export async function listLocalDecks(accountId) {
  const prefix = [owner(accountId), "card"];
  const range = IDBKeyRange.bound(prefix, [...prefix, []]);
  const cards = await store("readonly", (s) => promisifyRequest(s.getAll(range)));
  return cards.sort((a, b) => b.addedAt - a.addedAt);
}

export async function saveLocalDeck(accountId, { title, category, file, slides }) {
  const member = owner(accountId);
  const id = crypto.randomUUID();
  const card = { id, title, category, local: true, count: slides.length, cover: slides[0].image || null, addedAt: Date.now() };
  await setMany([
    [[member, "card", id], card],
    [[member, "book", id], { slides, original: file, filename: file.name }],
  ], store);
  return card;
}

export async function readLocalDeck(accountId, id) {
  return get([owner(accountId), "book", id], store);
}

export async function removeLocalDeck(accountId, id) {
  const member = owner(accountId);
  await delMany([[member, "card", id], [member, "book", id]], store);
}
