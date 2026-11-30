// Lazy-loaded on import only. Read text, never render embedded Office content,
// make a network request, or interpret the archive's HTML, SVG, links or macros.
import { strFromU8, unzipSync } from "fflate";

const MB = 1024 * 1024;
const MAX_SLIDES = 60;
const INVALID = "Choose an unencrypted .pptx saved by PowerPoint or another slide editor.";
const PARTS = /^(?:\[Content_Types\]\.xml|ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|(?:slides|notesSlides)\/[\w.-]+\.xml|slides\/_rels\/[\w.-]+\.xml\.rels))$/;
const all = (node, tag) => Array.from(node.getElementsByTagNameNS("*", tag));

function xml(parts, path) {
  if (!parts[path]) throw new Error(INVALID);
  const text = strFromU8(parts[path]);
  if (/<!DOCTYPE/i.test(text)) throw new Error(INVALID);
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (all(doc, "parsererror").length) throw new Error(INVALID);
  return doc;
}

// Resolve package relationships as paths, not URLs to fetch. Slide numbers on
// disk need not be in presentation order, nor match the numbers of their notes.
function related(parts, source, type) {
  const dir = source.slice(0, source.lastIndexOf("/") + 1);
  const path = `${dir}_rels/${source.slice(dir.length)}.rels`;
  const links = new Map();
  if (!parts[path]) return links;
  for (const r of all(xml(parts, path), "Relationship")) {
    if (!r.getAttribute("Type")?.endsWith(`/${type}`) || r.getAttribute("TargetMode") === "External") continue;
    const url = new URL(r.getAttribute("Target"), `https://package.invalid/${source}`);
    if (url.origin === "https://package.invalid") links.set(r.getAttribute("Id"), url.pathname.slice(1));
  }
  return links;
}

// Soft line breaks are significant: two specification lines must not become one word.
const paragraph = (p) => Array.from(p.children, (run) => run.localName === "br" ? "\n"
  : all(run, "t").map((t) => t.textContent).join("")).join("").trim();
const lines = (node) => all(node, "p").map(paragraph).filter(Boolean);
const placeholder = (shape) => all(shape, "ph")[0]?.getAttribute("type");

function readSlide(parts, path, index) {
  const doc = xml(parts, path);
  const titleShape = all(doc, "sp").find((s) => ["title", "ctrTitle"].includes(placeholder(s)));
  const paragraphs = all(doc, "p").filter((p) => !titleShape?.contains(p)).map(paragraph).filter(Boolean);
  const title = (titleShape && lines(titleShape).join(" ")) || paragraphs.shift() || `Slide ${index + 1}`;
  const notesPath = related(parts, path, "notesSlide").values().next().value;
  const note = notesPath ? all(xml(parts, notesPath), "sp").filter((s) => placeholder(s) === "body")
    .flatMap(lines).join("\n") : "";
  return { title: title.replace(/\s+/g, " "), text: paragraphs.join("\n"), note };
}

export async function importSlides(file, images = []) {
  if (!file || !/\.pptx$/i.test(file.name) || file.size < 22) throw new Error(INVALID);
  if (file.size > 20 * MB) throw new Error("Choose a PowerPoint of 20 MB or less.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let parts;
  let total = 0;
  let entries = 0;
  try {
    parts = unzipSync(bytes, { filter: ({ name, size, originalSize }) => {
      if (++entries > 6000) throw new Error("too many parts");
      if (!PARTS.test(name)) return false;
      total += Math.max(size, originalSize);
      if (originalSize > 2 * MB || total > 8 * MB) throw new Error("text too large");
      return true;
    } });
  } catch {
    throw new Error("This file could not be read as a .pptx. Try a smaller, unencrypted copy.");
  }
  const contentType = all(xml(parts, "[Content_Types].xml"), "Override").find((r) => r.getAttribute("PartName") === "/ppt/presentation.xml");
  if (contentType?.getAttribute("ContentType") !== "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml") throw new Error(INVALID);
  const source = "ppt/presentation.xml";
  const order = all(xml(parts, source), "sldIdLst")[0];
  const ids = order ? Array.from(order.children).filter((s) => s.localName === "sldId") : [];
  if (!ids.length || ids.length > MAX_SLIDES) throw new Error("Choose a deck with 1–60 slides.");
  const slidePaths = related(parts, source, "slide");
  const slides = ids.map((s, index) => {
    const rid = Array.from(s.attributes).find((a) => a.localName === "id" && a.namespaceURI)?.value;
    return readSlide(parts, slidePaths.get(rid), index);
  });

  if (images.length) {
    if (images.length !== slides.length) throw new Error(`Choose one image per slide (${slides.length} total), or clear the images for a text preview.`);
    if (images.reduce((n, f) => n + f.size, 0) > 30 * MB) throw new Error("Keep the slide images under 30 MB in total.");
    const ordered = [...images].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
    for (const [i, image] of ordered.entries()) {
      const h = new Uint8Array(await image.slice(0, 8).arrayBuffer());
      const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, j) => h[j] === v);
      if (!png && !(h[0] === 255 && h[1] === 216 && h[2] === 255)) throw new Error("Export the slide images as PNG or JPEG.");
      slides[i].image = image.slice(0, image.size, png ? "image/png" : "image/jpeg");
    }
  }
  return slides;
}
