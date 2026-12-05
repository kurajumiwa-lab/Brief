import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MyPages from "@/pages/page/MyPages";
import {
  addTag, formSnapshot, pageFormFromPage, pageFormPayload, validatePageForm, withNiche,
} from "@/pages/page/pageFormRules";
import {
  emptyWeek, formatWindow, hoursToPayload, isOpenNow, parseWindow, weekFromHours,
} from "@/lib/businessHours";

const mocks = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock("@/lib/api", () => ({
  businessPagesAPI: { list: mocks.list },
  apiError: (_e, fallback) => fallback,
}));
vi.mock("@/components/ui/Toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const page = (over = {}) => ({
  id: "page-1",
  handle: "amina",
  name: "Amina Nursing",
  tagline: "Home nursing, booked same day",
  place: "Kondele, Kisumu",
  status: "published",
  listed: true,
  is_primary: true,
  category: "Professional services",
  cover_url: "/uploads/cover.jpg",
  logo_url: "/uploads/logo.jpg",
  gallery_items: [],
  ...over,
});

beforeEach(() => {
  mocks.list.mockReset().mockResolvedValue({ data: { pages: [page()] } });
});

describe("my business pages", () => {
  it("names every page, says where it is and whether anyone can see it", async () => {
    mocks.list.mockResolvedValue({ data: { pages: [
      page(),
      page({ id: "page-2", handle: "amina-bakery", name: "Amina Bakery", place: "Milimani, Kisumu", status: "draft", is_primary: false, cover_url: null, logo_url: null, listed: false }),
      page({ id: "page-3", handle: "amina-events", name: "Amina Events", status: "unpublished", is_primary: false }),
    ] } });
    render(<MemoryRouter><MyPages /></MemoryRouter>);

    const cards = await screen.findAllByTestId("my-page-card");
    expect(cards).toHaveLength(3);
    expect(within(cards[0]).getByRole("heading", { name: "Amina Nursing" })).toBeInTheDocument();
    expect(within(cards[0]).getByText("Kondele, Kisumu")).toBeInTheDocument();
    expect(within(cards[0]).getByText("Published")).toBeInTheDocument();
    expect(within(cards[0]).getByRole("link", { name: "Edit page" })).toHaveAttribute("href", "/you/page?page=page-1");
    expect(within(cards[0]).getByRole("link", { name: /view page/i })).toHaveAttribute("href", "/page/amina");

    expect(within(cards[1]).getByText("Draft")).toBeInTheDocument();
    // a draft has no public address that works, so it is not offered
    expect(within(cards[1]).queryByRole("link", { name: /view page/i })).not.toBeInTheDocument();

    expect(within(cards[2]).getByText("Unpublished")).toBeInTheDocument();
    expect(within(cards[2]).getByRole("link", { name: /view page/i })).toHaveAttribute("href", "/page/amina-events");

    expect(screen.getByRole("link", { name: /create another page/i })).toHaveAttribute("href", "/you/page?new=1");
  });

  it("says when a published page is still missing what the directory needs", async () => {
    mocks.list.mockResolvedValue({ data: { pages: [page({ listed: false, cover_url: null, logo_url: null })] } });
    render(<MemoryRouter><MyPages /></MemoryRouter>);
    const card = await screen.findByTestId("my-page-card");
    expect(within(card).getByText("Published")).toBeInTheDocument();
    expect(within(card).getByText("Not listed yet")).toBeInTheDocument();
  });

  it("offers the first page to an owner who has none", async () => {
    mocks.list.mockResolvedValue({ data: { pages: [] } });
    render(<MemoryRouter><MyPages /></MemoryRouter>);
    expect(await screen.findByText(/You have no business page yet/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create your first page/i })).toHaveAttribute("href", "/you/page?new=1");
  });

  it("does not pretend it loaded when it could not", async () => {
    mocks.list.mockRejectedValue(new Error("offline"));
    render(<MemoryRouter><MyPages /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/could not be loaded/i)).toBeInTheDocument());
  });
});

describe("the page form, as data", () => {
  const stored = {
    name: "Amina Nursing", display_name: "Amina Nursing", tagline: "Home nursing", about: "We visit you.",
    category: "Professional services", categories: ["Professional services", "Cleaning"],
    tags: ["Home delivery"], phone: "+254712345678", whatsapp: "", website: "example.co.ke",
    location: "Next to the stage", county: "Kisumu", town: "Kisumu", estate: "Kondele",
    latitude: -0.095, longitude: 34.77, hours: [{ day: "Mon", windows: ["08:00–17:00"] }],
    status: "published", preset: "service", show_whatsapp: true,
    show_offers: true, show_hours: false, show_credentials: true,
    payment_type: "till", payment_number: "123456", payment_account: "",
  };

  it("reads a page, and sends only what the server takes", () => {
    const form = pageFormFromPage(stored);
    expect(form.display_name).toBe("Amina Nursing");
    expect(form.hours.find((day) => day.day === "Monday")).toMatchObject({ open: true, windows: [{ start: "08:00", end: "17:00" }] });
    const body = pageFormPayload(form);
    expect(Object.keys(body).sort()).toEqual([
      "about", "categories", "category", "county", "estate", "hours", "location", "name", "payment_account",
      "payment_number", "payment_type", "phone", "preset", "show_credentials", "show_hours", "show_offers",
      "show_whatsapp", "status", "tagline", "tags", "town", "website", "whatsapp",
    ].sort());
    // the niche leads the list; nothing typed here is lost
    expect(body.categories).toEqual(["Professional services", "Cleaning"]);
    expect(body.hours).toEqual([{ day: "Monday", windows: ["08:00-17:00"] }]);
    expect(body.website).toBe("example.co.ke");
  });

  it("sends the pin only when it was moved here", () => {
    const form = pageFormFromPage(stored);
    expect(pageFormPayload(form)).not.toHaveProperty("latitude");
    expect(pageFormPayload({ ...form, pin_changed: true })).toMatchObject({ latitude: -0.095, longitude: 34.77 });
    // a pin removed here is a pin removed on the server
    expect(pageFormPayload({ ...form, pin_changed: true, latitude: null, longitude: null })).toMatchObject({ latitude: null, longitude: null });
  });

  it("knows when there is anything to save, whatever order the keys came in", () => {
    const form = pageFormFromPage(stored);
    const reordered = Object.fromEntries(Object.entries(form).reverse());
    expect(formSnapshot(reordered)).toBe(formSnapshot(form));
    expect(formSnapshot({ ...form, tagline: "Home nursing, booked same day" })).not.toBe(formSnapshot(form));
  });

  it("adds a tag the way a person types one", () => {
    expect(addTag([], "  Home   delivery ")).toEqual({ tags: ["Home delivery"], problem: null });
    expect(addTag(["Home delivery"], "home DELIVERY")).toEqual({ tags: ["Home delivery"], problem: null });
    expect(addTag(["Home delivery"], "   ")).toEqual({ tags: ["Home delivery"], problem: null });
    expect(addTag([], "x".repeat(41)).problem).toMatch(/longer than 40/);
    expect(addTag(Array.from({ length: 12 }, (_, i) => `tag ${i}`), "one more").problem).toMatch(/Up to 12/);
  });

  it("names the first problem with a page", () => {
    const form = pageFormFromPage(stored);
    expect(validatePageForm(form)).toBeNull();
    expect(validatePageForm({ ...form, display_name: "  " })).toMatch(/business name/i);
    expect(validatePageForm({ ...form, tagline: "x".repeat(141) })).toMatch(/tagline/i);
    expect(validatePageForm({ ...form, about: "x".repeat(1001) })).toMatch(/description/i);
    expect(validatePageForm({ ...form, website: "not a site" })).toMatch(/web address/i);
  });

  it("keeps a page that already answers to more than one name", () => {
    expect(withNiche(["Cleaning", "Professional services"], "professional services")).toEqual(["professional services", "Cleaning"]);
    expect(withNiche(["Cleaning"], "")).toEqual(["Cleaning"]);
  });
});

describe("opening hours", () => {
  it("reads what a page stored, including older shapes", () => {
    const week = weekFromHours([{ day: "Mon", windows: ["08:00–17:00", "18:00-02:00"] }, { day: "Sat", windows: "09:00-13:00" }]);
    expect(week).toHaveLength(7);
    expect(week[0]).toEqual({ day: "Monday", open: true, windows: [{ start: "08:00", end: "17:00" }, { start: "18:00", end: "02:00" }] });
    expect(week[5]).toEqual({ day: "Saturday", open: true, windows: [{ start: "09:00", end: "13:00" }] });
    expect(week[1]).toEqual({ day: "Tuesday", open: false, windows: [] });
    expect(emptyWeek().every((day) => !day.open)).toBe(true);
  });

  it("sends only the days that are open", () => {
    const week = emptyWeek();
    week[0].open = true;
    week[0].windows = [{ start: "08:00", end: "17:00" }];
    week[2].open = true;
    week[2].windows = [];
    expect(hoursToPayload(week)).toEqual([{ day: "Monday", windows: ["08:00-17:00"] }]);
  });

  it("answers open, closed, or has not said", () => {
    const thursdayNoon = new Date("2026-12-03T09:00:00Z"); // 12:00 East Africa Time
    const thursdayNight = new Date("2026-12-03T20:30:00Z"); // 23:30
    const fridayEarly = new Date("2026-12-03T22:30:00Z"); // 01:30 on Friday
    const fridayMorning = new Date("2026-12-04T05:30:00Z"); // 08:30
    const hours = [{ day: "Thursday", windows: ["08:00-17:00", "18:00-02:00"] }];
    expect(isOpenNow(hours, thursdayNoon)).toBe(true);
    expect(isOpenNow(hours, thursdayNight)).toBe(true);
    // the tail of Thursday's overnight window is still Thursday's
    expect(isOpenNow(hours, fridayEarly)).toBe(true);
    expect(isOpenNow(hours, fridayMorning)).toBe(false);
    // a day the page never mentioned is closed
    expect(isOpenNow([{ day: "Monday", windows: ["08:00-17:00"] }], thursdayNoon)).toBe(false);
    expect(isOpenNow([], thursdayNoon)).toBeNull();
    expect(isOpenNow(null, thursdayNoon)).toBeNull();
    expect(isOpenNow([{ day: "Thursday", windows: [] }], thursdayNoon)).toBeNull();
    // published but unreadable is not "closed"
    expect(isOpenNow([{ day: "Thursday", windows: ["morning to evening"] }], thursdayNoon)).toBeNull();
  });

  it("says a window the way a person says it", () => {
    expect(parseWindow("08:00-17:00")).toEqual([480, 1020]);
    expect(parseWindow("08:00–17:00")).toEqual([480, 1020]);
    expect(parseWindow("9:00 - 5:00")).toEqual([540, 300]); // five in the morning, as written
    expect(parseWindow("08:00-08:00")).toBeNull();
    expect(parseWindow("all day")).toBeNull();
    expect(formatWindow("08:00-17:00")).toBe("8:00 am – 5:00 pm");
    expect(formatWindow("18:00-00:00")).toBe("6:00 pm – midnight");
    expect(formatWindow("12:00-12:30")).toBe("12:00 pm – 12:30 pm");
  });
});
