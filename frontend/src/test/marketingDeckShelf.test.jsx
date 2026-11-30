import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { File as UploadedFile } from "node:buffer";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MarketingDeckShelf from "@/components/home/MarketingDeckShelf";
import * as library from "@/lib/marketingDecks";

const button = (name) => screen.getByRole("button", { name });
const rail = () => screen.getByRole("list", { name: "Marketing PowerPoints" });
const first = library.EDITIONS[0];
afterEach(() => {
  library.listLocalDecks.mockRestore?.();
  library.saveLocalDeck.mockRestore?.();
});

describe("Marketing decks on Home", () => {
  it("filters one horizontal rail without changing Home or losing keyboard focus", () => {
    render(<MarketingDeckShelf />);
    expect(within(rail()).getAllByRole("listitem")).toHaveLength(library.EDITIONS.length);
    for (const [id, { filter }] of Object.entries(library.TOPICS)) {
      rail().scrollLeft = 70;
      const chip = button(filter); chip.focus(); fireEvent.click(chip);
      expect(chip).toHaveAttribute("aria-pressed", "true"); expect(chip).toHaveFocus();
      expect(rail().scrollLeft).toBe(0);
      expect(within(rail()).getAllByRole("button").map((b) => b.getAttribute("aria-label")))
        .toEqual(library.EDITIONS.filter((d) => d.category === id).map((d) => `Read ${d.title}`));
    }
    fireEvent.click(button("All"));
    expect(within(rail()).getAllByRole("listitem")).toHaveLength(library.EDITIONS.length);
  });

  it("opens at slide one, changes the page and notes together, and returns focus on Escape", async () => {
    render(<MarketingDeckShelf />);
    const cover = button(`Read ${first.title}`); cover.focus(); fireEvent.click(cover);
    const dialog = screen.getByRole("dialog", { name: first.title });
    await waitFor(() => expect(within(dialog).getByText(first.slides[0].note)).toBeVisible());
    expect(button("Previous slide")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button("Next slide"));
    expect(within(dialog).getByRole("status")).toHaveTextContent(`Slide 2 of ${first.count}`);
    expect(within(dialog).getByRole("heading", { name: first.slides[1].title })).toBeVisible();
    expect(within(dialog).getByText(first.slides[1].note)).toBeVisible();
    for (let i = 0; i < first.count; i++) fireEvent.keyDown(dialog, { key: "ArrowRight" });
    expect(button("Next slide")).toHaveAttribute("aria-disabled", "true");
    expect(within(dialog).getByText(first.slides.at(-1).note)).toBeVisible();
    const link = within(dialog).getByRole("link", { name: "Download PowerPoint" });
    expect(link).toHaveAttribute("href", first.original); expect(link).toHaveAttribute("download", first.filename);
    await waitFor(() => expect(button("Close")).toHaveFocus());
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull(); expect(cover).toHaveFocus();
    fireEvent.click(cover); expect(screen.getByText(first.slides[0].note)).toBeInTheDocument();
  });

  it("does not open a swiped card, or swallow a deliberate tap immediately afterwards", () => {
    render(<MarketingDeckShelf />);
    const cover = button(`Read ${first.title}`);
    const at = (clientX) => ({ touches: [{ clientX, clientY: 20 }] });
    fireEvent.touchStart(cover, at(130)); fireEvent.touchMove(cover, at(60)); fireEvent.touchEnd(cover);
    fireEvent.click(cover, { detail: 1 }); expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.touchStart(cover, at(60)); fireEvent.touchEnd(cover); fireEvent.click(cover, { detail: 1 });
    expect(screen.getByRole("dialog", { name: first.title })).toBeInTheDocument();
  });

  it("updates arrows on resize before scrolling and supports a focused rail’s arrow keys", () => {
    render(<MarketingDeckShelf />);
    const row = rail();
    Object.defineProperties(row, { clientWidth: { value: 400 }, scrollWidth: { value: 800 } });
    row.scrollBy = vi.fn();
    fireEvent(window, new Event("resize"));
    expect(button("Scroll Marketing PowerPoints left")).toBeDisabled();
    expect(button("Scroll Marketing PowerPoints right")).toBeEnabled();
    row.focus(); fireEvent.keyDown(row, { key: "ArrowRight" });
    expect(row.scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: 280 }));
    row.scrollLeft = 400; fireEvent.scroll(row);
    expect(button("Scroll Marketing PowerPoints right")).toBeDisabled();
    expect(button("Scroll Marketing PowerPoints left")).toBeEnabled();
  });

  it("keeps the public editions readable when personal storage is blocked", async () => {
    vi.spyOn(library, "listLocalDecks").mockRejectedValue(new Error("Unavailable"));
    render(<MarketingDeckShelf accountId={4} />);
    expect(await screen.findByText(/Browser storage is unavailable/)).toBeVisible(); expect(button("Add deck")).toBeDisabled();
    fireEvent.click(button(`Read ${first.title}`)); expect(screen.getByRole("link", { name: "Download PowerPoint" })).toBeInTheDocument();
  });

  it("imports a real .pptx, reopens it after remount, and removes only the device copy", async () => {
    const mount = render(<MarketingDeckShelf accountId={801} />);
    await waitFor(() => expect(button("Add deck")).toBeEnabled());
    fireEvent.click(button("Specs")); fireEvent.click(button("Add deck"));
    expect(screen.getByLabelText("Topic")).toHaveValue("spec");
    const file = new UploadedFile([readFileSync(`public${first.original}`)], "Sample.pptx");
    fireEvent.change(screen.getByLabelText("PowerPoint file"), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText(/Deck title/), { target: { value: "My field guide" } });
    fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "article" } });
    fireEvent.submit(button("Add to shelf").form);
    expect(await screen.findByText("Added “My field guide” to this device.")).toBeInTheDocument();
    expect(button("Articles")).toHaveAttribute("aria-pressed", "true");
    expect(within(rail()).getAllByRole("button")[0]).toHaveAccessibleName("Read My field guide");
    mount.unmount();
    render(<MarketingDeckShelf accountId={801} />);
    fireEvent.click(await screen.findByRole("button", { name: "Read My field guide" }));
    expect(await screen.findByText(first.slides[0].note)).toBeInTheDocument();
    fireEvent.click(button("Remove from this device")); fireEvent.click(button("Keep deck"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(button("Remove from this device")); fireEvent.click(button("Remove copy"));
    await screen.findByText("Deck removed from this device.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Read My field guide" })).toBeNull();
    expect(within(rail()).getAllByRole("listitem")).toHaveLength(library.EDITIONS.length);
  });

  it("explains a rejected file without adding or publishing anything", async () => {
    vi.spyOn(library, "listLocalDecks").mockResolvedValue([]);
    const save = vi.spyOn(library, "saveLocalDeck");
    render(<MarketingDeckShelf accountId={4} />);
    await waitFor(() => expect(button("Add deck")).toBeEnabled()); fireEvent.click(button("Add deck"));
    fireEvent.change(screen.getByLabelText("PowerPoint file"), { target: { files: [new File(["not slides"], "notes.txt")] } });
    fireEvent.submit(button("Add to shelf").form);
    expect(await screen.findByRole("alert")).toHaveTextContent(".pptx");
    expect(save).not.toHaveBeenCalled(); expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
