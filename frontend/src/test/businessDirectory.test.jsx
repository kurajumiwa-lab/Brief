import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import BusinessDirectory from "@/components/business/BusinessDirectory";
import BusinessCard, { distanceLabel } from "@/components/business/BusinessCard";
import BusinessBadges from "@/components/business/BusinessBadges";
import BusinessHero from "@/components/business/BusinessHero";
import { BUSINESS_CATEGORIES, SUGGESTED_TAGS } from "@/config/businessCategories";

const mocks = vi.hoisted(() => ({ discover: vi.fn() }));

vi.mock("@/lib/api", () => ({
  businessPagesAPI: { discover: mocks.discover },
  apiError: (_e, fallback) => fallback,
}));

const LOCATION = { lat: -0.095, lng: 34.77, radius_km: 15 };

const card = (over = {}) => ({
  id: "page-1",
  handle: "kondele-bakery",
  to: "/page/kondele-bakery",
  name: "Kondele Bakery",
  category: "Restaurants",
  categories: ["Restaurants"],
  tags: ["Home delivery", "Affordable"],
  summary: "Fresh bread and cakes, delivered in the morning.",
  place: "Kondele, Kisumu",
  logo_url: "/uploads/logo.jpg",
  cover_url: "/uploads/cover.jpg",
  gallery_count: 3,
  distance_km: 2.34,
  near_you: true,
  open_now: true,
  verified: true,
  followers: 9,
  badges: ["verified", "popular", "near_you", "open_now"],
  ...over,
});

const directory = (over = {}) => ({
  pages: [card()],
  total: 1,
  categories: BUSINESS_CATEGORIES.map((entry, index) => ({ name: entry.name, pages: index === 0 ? 1 : 0, in_taxonomy: true })),
  tags: [{ tag: "Home delivery", pages: 1 }, { tag: "Affordable", pages: 1 }, { tag: "24 hours", pages: 4 }],
  niches: [{ niche: "Restaurants", pages: 1, to: "/regions?kind=person&category=Restaurants" }],
  ...over,
});

const ok = (data) => Promise.resolve({ data });

function Probe() {
  const { search } = useLocation();
  return <output data-testid="url">{search}</output>;
}

function mount(props = {}, path = "/regions?kind=person") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<><BusinessDirectory query="" location={LOCATION} {...props} /><Probe /></>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocks.discover.mockReset().mockImplementation(() => ok(directory()));
});

describe("a business, as a card", () => {
  it("is looked at before it is read: photograph, name, category, tags, place, distance", () => {
    render(<MemoryRouter><ul><BusinessCard page={card()} /></ul></MemoryRouter>);
    const item = screen.getByTestId("business-card");
    const images = within(item).getAllByRole("img");
    // Media normalises a bare storage key onto the static mount.
    expect(images[0]).toHaveAttribute("src", "/static/uploads/cover.jpg");
    expect(images[1]).toHaveAttribute("src", "/static/uploads/logo.jpg");
    expect(within(item).getByRole("link", { name: "Kondele Bakery" })).toHaveAttribute("href", "/page/kondele-bakery");
    expect(within(item).getByText("Restaurants")).toBeInTheDocument();
    expect(within(item).getByText("Home delivery")).toBeInTheDocument();
    expect(within(item).getByText("Kondele, Kisumu")).toBeInTheDocument();
    // A public page publishes an area, so its distance is an "about".
    expect(within(item).getByText("about 2.3 km away")).toBeInTheDocument();
    expect(within(item).getByText("View page")).toBeInTheDocument();
    expect(within(item).getByTestId("business-badges")).toHaveTextContent("Verified");
    expect(within(item).getByTestId("business-badges")).toHaveTextContent("Near you");
  });

  it("never invents a distance, and never shows a broken photograph", () => {
    render(<MemoryRouter><ul><BusinessCard page={card({ distance_km: null, cover_url: null, gallery_url: null, logo_url: null, badges: [] })} /></ul></MemoryRouter>);
    const item = screen.getByTestId("business-card");
    expect(within(item).queryByText(/away/)).not.toBeInTheDocument();
    expect(within(item).queryByRole("img")).not.toBeInTheDocument();
    // the category's own icon stands in — never a borrowed picture
    expect(within(item).queryByTestId("business-badges")).not.toBeInTheDocument();
  });

  it("says distance the way a person says it", () => {
    expect(distanceLabel(0.35)).toBe("350 m away");
    expect(distanceLabel(0.02)).toBe("50 m away");
    expect(distanceLabel(2.34)).toBe("2.3 km away");
    expect(distanceLabel(14.2)).toBe("14 km away");
    expect(distanceLabel(null)).toBeNull();
    expect(distanceLabel(undefined)).toBeNull();
    // An area is about a kilometre across, so it is never said to the metre.
    expect(distanceLabel(0.35, true)).toBe("under 1 km away");
    expect(distanceLabel(2.34, true)).toBe("about 2.3 km away");
    expect(distanceLabel(14.2, true)).toBe("about 14 km away");
  });
});

describe("the four badges", () => {
  it("shows only badges the server actually awarded, and carries the evidence for Popular", () => {
    render(<BusinessBadges badges={["verified", "popular", "invented"]} followers={7} />);
    const badges = screen.getByTestId("business-badges");
    expect(within(badges).getByText("Verified")).toBeInTheDocument();
    expect(within(badges).getByText("Popular · 7")).toBeInTheDocument();
    expect(within(badges).queryByText("invented")).not.toBeInTheDocument();
  });

  it("says nothing at all when there is nothing to say", () => {
    const { container } = render(<BusinessBadges badges={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("the directory", () => {
  it("opens with a photograph and the ten categories, then the cards", async () => {
    render(<MemoryRouter><BusinessHero /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: /discover businesses and services/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /list your business/i })).toHaveAttribute("href", "/you/page");

    mount();
    expect(await screen.findByTestId("business-card")).toBeInTheDocument();
    const chips = screen.getByTestId("page-niches");
    for (const { name } of BUSINESS_CATEGORIES) {
      expect(within(chips).getByRole("button", { name: new RegExp(`^${name.replace("&", "&")}`) })).toBeInTheDocument();
    }
    expect(within(chips).getByRole("button", { name: /All categories/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("page-tags")).toHaveTextContent("24 hours");
    // the ten the brief named, and the six example tags, are all present
    expect(SUGGESTED_TAGS).toHaveLength(6);
    await waitFor(() => expect(mocks.discover).toHaveBeenCalledWith(expect.objectContaining({
      lat: LOCATION.lat, lng: LOCATION.lng, radius_km: 15, sort: "newest", limit: 60,
    })));
  });

  it("narrows to a category, and the choice is in the link", async () => {
    mount();
    const chips = await screen.findByTestId("page-niches");
    fireEvent.click(within(chips).getByRole("button", { name: /^Furniture/ }));
    await waitFor(() => expect(mocks.discover).toHaveBeenLastCalledWith(expect.objectContaining({ category: "Furniture" })));
    expect(screen.getByTestId("url")).toHaveTextContent("category=Furniture");
  });

  it("narrows by the owner's own words: two tags must both be carried", async () => {
    mount();
    const tags = await screen.findByTestId("page-tags");
    fireEvent.click(within(tags).getByRole("button", { name: /^Home delivery/ }));
    fireEvent.click(within(tags).getByRole("button", { name: /^Affordable/ }));
    await waitFor(() => expect(mocks.discover).toHaveBeenLastCalledWith(expect.objectContaining({ tags: "Home delivery,Affordable" })));
    expect(screen.getByTestId("url")).toHaveTextContent("tag=Home+delivery%2CAffordable");

    // pressing a chosen tag again takes it off
    fireEvent.click(within(screen.getByTestId("page-tags")).getByRole("button", { name: /^Affordable/ }));
    await waitFor(() => expect(mocks.discover).toHaveBeenLastCalledWith(expect.objectContaining({ tags: "Home delivery" })));
  });

  it("keeps a tag from a link on screen even when nothing is listed under it", async () => {
    mocks.discover.mockImplementation(() => ok(directory({ pages: [], total: 0, tags: [] })));
    mount({}, "/regions?kind=person&tag=Premium");
    expect(await screen.findByTestId("page-directory-empty")).toHaveTextContent(/carries all of those tags/i);
    expect(within(screen.getByTestId("page-tags")).getByRole("button", { name: /^Premium/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("says what is missing when a category has nobody in it", async () => {
    mocks.discover.mockImplementation(() => ok(directory({ pages: [], total: 0 })));
    mount({}, "/regions?kind=person&category=Cleaning");
    expect(await screen.findByTestId("page-directory-empty")).toHaveTextContent("No businesses in Cleaning yet.");
  });

  it("offers to try again when the directory cannot be read", async () => {
    mocks.discover.mockRejectedValueOnce(new Error("offline"));
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("Businesses could not be loaded.");
    mocks.discover.mockImplementation(() => ok(directory()));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("business-card")).toBeInTheDocument();
  });

  it("can limit itself to what is inside the radius, only when there is a point", async () => {
    mount();
    await screen.findByTestId("business-card");
    fireEvent.click(screen.getByLabelText(/Within 15 km/));
    await waitFor(() => expect(mocks.discover).toHaveBeenLastCalledWith(expect.objectContaining({ within_radius: true })));

    cleanup();
    mocks.discover.mockClear();
    mount({ location: null });
    await waitFor(() => expect(mocks.discover).toHaveBeenCalled());
    expect(screen.queryByLabelText(/Within/)).not.toBeInTheDocument();
    expect(mocks.discover).toHaveBeenCalledWith(expect.not.objectContaining({ lat: expect.anything() }));
  });

  it("sorts by what a person asks for", async () => {
    mount();
    await screen.findByTestId("business-card");
    fireEvent.change(screen.getByLabelText("Sort businesses"), { target: { value: "nearest" } });
    await waitFor(() => expect(mocks.discover).toHaveBeenLastCalledWith(expect.objectContaining({ sort: "nearest" })));
    expect(screen.getByTestId("url")).toHaveTextContent("sort=nearest");
  });
});
