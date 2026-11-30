import "fake-indexeddb/auto";
import { File } from "node:buffer";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { EDITIONS, TOPICS, listLocalDecks, readLocalDeck, removeLocalDeck, saveLocalDeck } from "@/lib/marketingDecks";
import { importSlides } from "@/lib/readPowerPoint";

const bytes = (path) => readFileSync(resolve("public", `.${path}`));
const pptx = (deck = EDITIONS[0]) => new File([bytes(deck.original)], deck.filename);
const normalize = (s) => s.replace(/\s+/g, " ").trim();

describe("editorial assets", () => {
  it("covers all three topics, with distinct ids and a cover for every edition", () => {
    expect(new Set(EDITIONS.map((d) => d.category))).toEqual(new Set(Object.keys(TOPICS)));
    expect(new Set(EDITIONS.map((d) => d.id)).size).toBe(EDITIONS.length);
    for (const deck of EDITIONS) expect(deck.cover).toBe(deck.slides[0].image);
  });

  it.each(EDITIONS)("$id: every preview has an editable slide and matching speaker notes in the download", async (deck) => {
    const parsed = await importSlides(pptx(deck));
    expect(parsed).toHaveLength(deck.count);
    for (const [index, slide] of deck.slides.entries()) {
      const content = normalize(`${parsed[index].title} ${parsed[index].text}`);
      expect(content).toContain(normalize(slide.title));
      expect(content).toContain(normalize(slide.text));
      expect(parsed[index].note).toBe(slide.note);
      const preview = bytes(slide.image);
      expect(preview.subarray(0, 4).toString()).toBe("RIFF");
      expect(preview.subarray(8, 12).toString()).toBe("WEBP");
    }
  });
});

describe("PowerPoint imports", () => {
  it("uses presentation order and each slide’s notes relationship, not filename order", async () => {
    const parts = unzipSync(bytes(EDITIONS[0].original));
    const name = "ppt/presentation.xml";
    const doc = new DOMParser().parseFromString(strFromU8(parts[name]), "application/xml");
    const list = doc.getElementsByTagNameNS("*", "sldIdLst")[0];
    list.prepend(list.lastElementChild);
    parts[name] = strToU8(new XMLSerializer().serializeToString(doc));
    const result = await importSlides(new File([zipSync(parts)], "reordered.pptx"));
    expect(result[0].note).toBe(EDITIONS[0].slides.at(-1).note);
    expect(result[1].note).toBe(EDITIONS[0].slides[0].note);
  });

  it("accepts optional numbered images in natural order, but never silently mismatches slides", async () => {
    const png = (name, marker) => new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, marker])], name);
    const images = [png("Slide10.png", 10), png("Slide1.png", 1), png("Slide2.png", 2)];
    const result = await importSlides(pptx(), images);
    expect(await Promise.all(result.map(async ({ image }) => new Uint8Array(await image.arrayBuffer()).at(-1)))).toEqual([1, 2, 10]);
    await expect(importSlides(pptx(), images.slice(0, 1))).rejects.toThrow("one image per slide");
    await expect(importSlides(pptx(), [images[0], images[1], new File(["not a slide"], "Slide3.png")])).rejects.toThrow("PNG or JPEG");
  });

  it("explains non-PowerPoints, unreadable packages and limits", async () => {
    await expect(importSlides(new File(["slides"], "old.ppt"))).rejects.toThrow(".pptx");
    await expect(importSlides(new File(["notes".repeat(8)], "slides.pptx"))).rejects.toThrow("could not be read");
    await expect(importSlides({ name: "too-big.pptx", size: 21 * 1024 * 1024 })).rejects.toThrow("20 MB");
    await expect(importSlides(new File([zipSync({ "notes.txt": strToU8("hello") })], "file.pptx"))).rejects.toThrow(".pptx");
  });
});

describe("personal device copies", () => {
  it("lists light covers only and isolates reads, writes and deletion between accounts", async () => {
    const file = pptx();
    const slides = await importSlides(file);
    const card = await saveLocalDeck(101, { file, slides, title: "My copy", category: "article" });
    expect(await listLocalDecks(101)).toEqual([card]);
    expect(card).not.toHaveProperty("original"); expect(card).not.toHaveProperty("slides");
    expect(await listLocalDecks(202)).toEqual([]);
    expect(await readLocalDeck(202, card.id)).toBeUndefined();
    await removeLocalDeck(202, card.id);
    const saved = await readLocalDeck(101, card.id);
    expect(saved.filename).toBe(file.name);
    expect(new Uint8Array(await saved.original.arrayBuffer())).toEqual(new Uint8Array(await file.arrayBuffer()));
    expect(saved.slides).toEqual(slides);
    await removeLocalDeck(101, card.id);
    expect(await listLocalDecks(101)).toEqual([]);
    expect(await readLocalDeck(101, card.id)).toBeUndefined();
    await expect(listLocalDecks(null)).rejects.toThrow("Sign in");
  });
});
