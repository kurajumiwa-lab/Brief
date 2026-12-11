import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import EditionViewer from "@/components/editions/EditionViewer";

/**
 * The immersive viewer, asserted the way a thumb uses it: tap, swipe, arrow
 * keys — and the two things that must never be swallowed by those gestures
 * (a link and a media player).
 */

const event = {
  kind: "event",
  id: "ev-1",
  title: "Sourcing trip",
  subtitle: "Sat 12 Dec · 6:30 AM · KICC",
  facts: [
    { label: "When", value: "Sat 12 Dec · 6:30 AM" },
    { label: "Entry", value: "KSh 500" },
  ],
  url: "/e/trip/site",
  cta: "See the event",
  state: "live",
};

const edition = {
  id: "ed-1",
  slug: "come-with-us",
  title: "Come with us",
  summary: "A morning at the wholesale market.",
  category: "event",
  cover_tone: "forest",
  publisher: { name: "Amina Otieno", handle: "amina" },
  subject: event,
  slides: [
    { kind: "cover", heading: "Come with us" },
    { kind: "story", heading: "Why come", body: "We buy together and pay less." },
    { kind: "media", heading: "Listen", media_url: "/static/uploads/x/note.mp3", media_kind: "audio" },
    { kind: "action", heading: "Save your place", cta_url: "/e/trip/site", cta_label: "See the event" },
  ],
};

const wrap = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);
const next = () => screen.getByRole("button", { name: "Next slide" });
const previous = () => screen.getByRole("button", { name: "Previous slide" });
const counter = () => screen.getByText(/^Slide \d of \d$/);

describe("the edition viewer", () => {
  it("opens on the cover and says whose it is and what it is about", () => {
    wrap(<EditionViewer edition={edition} />);
    expect(screen.getByRole("heading", { name: "Come with us" })).toBeInTheDocument();
    expect(screen.getByText("Event")).toBeInTheDocument();
    // Named twice on purpose: in the header on every slide, and on the cover.
    expect(screen.getAllByText("Amina Otieno")).toHaveLength(2);
    expect(screen.getByText("About Sourcing trip")).toBeInTheDocument();
    expect(counter()).toHaveTextContent("Slide 1 of 4");
    expect(previous()).toBeDisabled();
    expect(screen.getByRole("progressbar", { name: "Slide progress" })).toHaveAttribute("aria-valuenow", "1");
  });

  it("moves by tap, by arrow key and by swipe, and stops at both ends", () => {
    wrap(<EditionViewer edition={edition} />);
    fireEvent.click(next());
    expect(screen.getByRole("heading", { name: "Why come" })).toBeInTheDocument();
    expect(counter()).toHaveTextContent("Slide 2 of 4");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(counter()).toHaveTextContent("Slide 3 of 4");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(counter()).toHaveTextContent("Slide 2 of 4");

    // A horizontal swipe goes forward; a vertical one is a scroll and changes nothing.
    const stage = screen.getByRole("group", { name: "Come with us" });
    const at = (x, y) => ({ touches: [{ clientX: x, clientY: y }], changedTouches: [{ clientX: x, clientY: y }] });
    fireEvent.touchStart(stage, at(220, 100));
    fireEvent.touchEnd(stage, at(60, 110));
    expect(counter()).toHaveTextContent("Slide 3 of 4");
    fireEvent.touchStart(stage, at(100, 100));
    fireEvent.touchEnd(stage, at(110, 300));
    expect(counter()).toHaveTextContent("Slide 3 of 4");

    fireEvent.click(previous());
    fireEvent.click(previous());
    fireEvent.click(previous());
    expect(counter()).toHaveTextContent("Slide 1 of 4");
    expect(previous()).toBeDisabled();
  });

  it("treats a clean tap on the slide as next or previous, and nothing else as a tap", () => {
    const { container } = wrap(<EditionViewer edition={edition} />);
    const stage = next().parentElement;
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, right: 300, bottom: 600, width: 300, height: 600 });

    const tap = (x, y, from = null) => {
      if (from) {
        const down = new Event("pointerdown", { bubbles: true });
        Object.assign(down, { clientX: from[0], clientY: from[1] });
        fireEvent(stage, down);
      }
      fireEvent.click(stage, { clientX: x, clientY: y });
    };

    // The right two thirds goes forward, the left third goes back.
    tap(250, 100, [250, 100]);
    expect(counter()).toHaveTextContent("Slide 2 of 4");
    tap(60, 100, [60, 100]);
    expect(counter()).toHaveTextContent("Slide 1 of 4");

    // A drag — a scroll, a swipe or selecting words — is not a tap.
    tap(250, 260, [250, 100]);
    expect(counter()).toHaveTextContent("Slide 1 of 4");

    // The slide's own player takes its own taps and the deck stays put.
    fireEvent.click(next());
    fireEvent.click(next());
    fireEvent.click(container.querySelector("audio"));
    expect(counter()).toHaveTextContent("Slide 3 of 4");
  });

  it("plays a slide's audio, and stops it when the slide is left", () => {
    const { container } = wrap(<EditionViewer edition={edition} />);
    expect(container.querySelector("audio")).toBeNull();
    fireEvent.click(next());
    fireEvent.click(next());
    const audio = container.querySelector("audio");
    expect(audio).toHaveAttribute("src", "/static/uploads/x/note.mp3");
    fireEvent.click(next());
    // Leaving the slide unmounts the player, which is what stops it playing.
    expect(container.querySelector("audio")).toBeNull();
  });

  it("ends on the live record: its facts, its button, and one tap counted", () => {
    const onTap = vi.fn();
    wrap(<EditionViewer edition={edition} onTap={onTap} />);
    for (let i = 0; i < 3; i++) fireEvent.click(next());
    expect(next()).toBeDisabled();
    expect(screen.getByText("When")).toBeInTheDocument();
    expect(screen.getByText("KSh 500")).toBeInTheDocument();
    const button = screen.getByRole("link", { name: /See the event/ });
    expect(button).toHaveAttribute("href", "/e/trip/site");
    fireEvent.click(button);
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it("says so when the record has closed, instead of offering a dead button", () => {
    const closed = {
      ...edition,
      subject: { ...event, state: "closed", url: null, cta: null },
      slides: [...edition.slides.slice(0, 3), { kind: "action", heading: "Take a seat" }],
    };
    wrap(<EditionViewer edition={closed} />);
    for (let i = 0; i < 3; i++) fireEvent.click(next());
    expect(screen.getByRole("status")).toHaveTextContent("This event has closed.");
    // No dead button: the only link left is the disclosure label, which
    // always leads somewhere real — the editorial & sponsorship policy.
    for (const link of screen.getAllByRole("link")) {
      expect(link).toHaveAttribute("href", "/editions/policies");
    }
  });

  it("opens a sponsor's destination in a new tab and leaves on Escape", () => {
    const onClose = vi.fn();
    const sponsored = {
      ...edition,
      category: "sponsored",
      subject: { kind: "sponsored", title: "A partner offer", facts: [], url: "https://partner.example/offer", cta: "Visit the partner", state: "live" },
      slides: [
        { kind: "cover", heading: "A partner offer" },
        { kind: "action", heading: "Find out more", cta_url: "https://partner.example/offer", cta_label: "Visit the partner" },
      ],
    };
    wrap(<EditionViewer edition={sponsored} onClose={onClose} />);
    expect(screen.getByText("Sponsored")).toBeInTheDocument();
    fireEvent.click(next());
    const link = screen.getByRole("link", { name: /Visit the partner/ });
    expect(link).toHaveAttribute("href", "https://partner.example/offer");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders a list and a quote as themselves", () => {
    const mixed = {
      ...edition,
      subject: null,
      slides: [
        { kind: "cover", heading: "How we buy maize" },
        { kind: "list", heading: "How it works", bullets: ["Join the table", "We order together"] },
        { kind: "quote", heading: "A buyer", body: "I saved four hundred shillings." },
      ],
    };
    wrap(<EditionViewer edition={mixed} />);
    fireEvent.click(next());
    const list = screen.getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(next());
    expect(screen.getByText("I saved four hundred shillings.")).toBeInTheDocument();
    expect(screen.getByText("A buyer")).toBeInTheDocument();
  });
});
