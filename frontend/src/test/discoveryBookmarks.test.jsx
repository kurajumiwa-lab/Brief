import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The discovery bookmark library: the rules a cover lives by, and the
 * reader's own shelf of covers. What is pinned here is the contract in
 * lib/discoveryBookmarks — one image one function (except merch & services),
 * real doors only, and the reader as author of their own collection.
 */

const outside = vi.hoisted(() => ({ location: null }));
vi.mock("@/stores/outsideStore", () => ({
  useOutsideStore: (selector) => selector(outside),
}));

import {
  addCustomBookmark,
  bookmarkImage,
  DESTINATIONS,
  loadCustom,
  MAX_CUSTOM,
  removeCustomBookmark,
  SYSTEM_BOOKMARKS,
} from "@/lib/discoveryBookmarks";
import DiscoverFeed from "@/components/desktop/DiscoverFeed";

beforeEach(() => {
  window.localStorage.clear();
});

describe("the cover library's rules", () => {
  it("codes one image to one function — and lets merch covers wear the live item", () => {
    const nearbyCover = SYSTEM_BOOKMARKS.find((cover) => cover.key === "nearby");
    const eventsCover = SYSTEM_BOOKMARKS.find((cover) => cover.key === "events");

    // The permanent code: the same picture every time the shelf is empty.
    expect(bookmarkImage(nearbyCover, null)).toContain("commerce-street");
    // The merch & services exception: the cover wears the item's own photo…
    const live = bookmarkImage(nearbyCover, { id: "l-1", kind: "listing", title: "Maize flour" });
    expect(live).toContain("/photos/kenya/");
    // …and every other cover keeps its permanent picture whatever is live.
    expect(bookmarkImage(eventsCover, { id: "l-1", kind: "listing" })).toContain("culture-conference");
  });

  it("lets the reader author a bookmark only through a real door and a library image", () => {
    expect(() => addCustomBookmark({ name: "", target: "/regions", image: "hero-market" }))
      .toThrow(/name/i);
    expect(() => addCustomBookmark({ name: "My door", target: "javascript:alert(1)", image: "hero-market" }))
      .toThrow(/door/i);
    expect(() => addCustomBookmark({ name: "My door", target: "/not-a-page", image: "hero-market" }))
      .toThrow(/door/i);
    expect(() => addCustomBookmark({ name: "My door", target: "/regions", image: "http://evil/x.jpg" }))
      .toThrow(/library images/i);

    const cover = addCustomBookmark({ name: "Tea prices", target: "/market-opportunities", image: "banner-produce" });
    expect(cover.name).toBe("Tea prices");
    expect(loadCustom()).toHaveLength(1);
    removeCustomBookmark(cover.id);
    expect(loadCustom()).toHaveLength(0);
  });

  it("keeps the collection small and honest", () => {
    for (let i = 0; i < MAX_CUSTOM; i += 1) {
      addCustomBookmark({ name: `Cover ${i}`, target: DESTINATIONS[i % DESTINATIONS.length].value, image: "hero-market" });
    }
    expect(loadCustom()).toHaveLength(MAX_CUSTOM);
    expect(() => addCustomBookmark({ name: "One more", target: "/regions", image: "hero-market" }))
      .toThrow(/remove one/i);
  });
});

describe("the reader's own covers in the strip", () => {
  it("adds a cover through the '+' and opens on it immediately", () => {
    render(
      <MemoryRouter>
        <DiscoverFeed name="Amina" />
      </MemoryRouter>
    );
    // The system collection renders first: six covers, no custom yet.
    expect(screen.getAllByRole("tab")).toHaveLength(6);

    fireEvent.click(screen.getByTestId("bookmark-add"));
    fireEvent.change(screen.getByPlaceholderText("Two words at most"), { target: { value: "Tea prices" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Door" }), { target: { value: "/market-opportunities" } });
    fireEvent.click(screen.getByRole("radio", { name: "banner-produce" }));
    fireEvent.click(screen.getByRole("button", { name: "Add bookmark" }));

    // The new cover joins the strip and is picked at once — the reader sees
    // what they made without hunting for it.
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(7);
    expect(tabs[6]).toHaveAccessibleName("Tea prices");
    expect(tabs[6]).toHaveAttribute("aria-selected", "true");
    const stage = screen.getByRole("tabpanel", { name: "Tea prices" });
    expect(within(stage).getByText(/opens Business opportunities/)).toBeInTheDocument();
    // Its picture is its door, into the shelf it names.
    expect(within(stage).getAllByRole("link")[0]).toHaveAttribute("href", "/market-opportunities");
  });

  it("refuses a nameless cover in the sheet instead of saving it", () => {
    render(
      <MemoryRouter>
        <DiscoverFeed name="Amina" />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByTestId("bookmark-add"));
    fireEvent.change(screen.getByRole("combobox", { name: "Door" }), { target: { value: "/regions" } });
    // The save stays shut until the cover says what it is.
    expect(screen.getByRole("button", { name: "Add bookmark" })).toBeDisabled();
    expect(screen.getAllByRole("tab")).toHaveLength(6);
  });

  it("removes a cover as easily as it was added", () => {
    addCustomBookmark({ name: "Tea prices", target: "/market-opportunities", image: "banner-produce" });
    render(
      <MemoryRouter>
        <DiscoverFeed name="Amina" />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByTestId("bookmark-add"));
    fireEvent.click(screen.getByRole("button", { name: "Remove Tea prices" }));
    expect(screen.getAllByRole("tab")).toHaveLength(6);
    expect(loadCustom()).toHaveLength(0);
  });
});
