import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: { token: null, vendor: null },
  magazine: {
    feed: vi.fn(), read: vi.fn(), mine: vi.fn(), myRole: vi.fn(), bookmarks: vi.fn(),
    following: vi.fn(), creators: vi.fn(), follow: vi.fn(), bookmark: vi.fn(), comic: vi.fn(),
  },
  digest: { mySubmissions: vi.fn() },
  earnings: { me: vi.fn() },
  editions: { uploadMedia: vi.fn() },
}));

vi.mock("@/lib/api", () => ({
  magazineAPI: mocks.magazine,
  digestAPI: mocks.digest,
  earningsAPI: mocks.earnings,
  editionsAPI: mocks.editions,
  apiError: (error, fallback) => error?.response?.data?.detail || fallback,
}));
vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) => selector(mocks.auth),
}));

import MagazineDiscover from "@/pages/magazine/MagazineDiscover";
import MagazineWriters from "@/pages/magazine/MagazineWriters";
import MagazineLibrary from "@/pages/magazine/MagazineLibrary";
import MagazineAccount from "@/pages/magazine/MagazineAccount";
import MagazineMine from "@/pages/magazine/MagazineMine";
import MagazineReader from "@/pages/magazine/MagazineReader";
import { clearReadingHistory, loadReadingHistory, recordReading } from "@/lib/magazineLibrary";
import { readingMinutes } from "@/lib/magazine";

const story = {
  id: "hybrid-1", slug: "hybrid-story", title: "A hybrid editorial story",
  summary: "A real summary", format: "article", department: "technology",
  department_label: "Technology & Innovation", category: "story", category_label: "Story",
  cover_url: null, cover_tone: "forest", published_at: "2026-12-01T10:00:00", status: "published",
  creator: { handle: "writer", name: "Amina Writer", following: false },
  slides: [{ kind: "cover", heading: "A hybrid editorial story" }, { kind: "story", body: "A real paragraph with enough words to read." }],
  engagement: { likes: 0, bookmarks: 0, comments: 0, liked: false, bookmarked: false }, comments: [],
};
const creator = {
  handle: "writer", name: "Amina Writer", biography: "Technology writer", avatar_url: null,
  contributor_category: "writer", publications: 1, followers: 2, following: false,
};

function route(element, path, routePath) {
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route path={routePath} element={element} /></Routes></MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.auth.token = null;
  mocks.auth.vendor = null;
  mocks.magazine.feed.mockResolvedValue({ data: { items: [], total: 0 } });
  mocks.magazine.read.mockResolvedValue({ data: story });
  mocks.magazine.mine.mockResolvedValue({ data: { items: [] } });
  mocks.magazine.myRole.mockResolvedValue({ data: { role: "contributor", can_review: false } });
  mocks.magazine.bookmarks.mockResolvedValue({ data: { items: [] } });
  mocks.magazine.following.mockResolvedValue({ data: { items: [] } });
  mocks.magazine.creators.mockResolvedValue({ data: { items: [], total: 0 } });
  mocks.magazine.follow.mockResolvedValue({ data: { following: true } });
  mocks.magazine.bookmark.mockResolvedValue({ data: { active: false } });
  mocks.digest.mySubmissions.mockResolvedValue({ data: { submissions: [] } });
  mocks.earnings.me.mockResolvedValue({ data: { commissions: { reward_points: 0, magazine_reward_points: 0, accepted_magazine_contributions: 0 } } });
});

describe("hybrid magazine discovery and library", () => {
  it("uses deep-linked department filters in the real feed request", async () => {
    mocks.magazine.feed.mockResolvedValue({ data: { items: [story], total: 1 } });
    route(<MagazineDiscover />, "/magazine/discover?department=technology", "/magazine/discover");
    expect(await screen.findAllByText("A hybrid editorial story")).not.toHaveLength(0);
    expect(mocks.magazine.feed).toHaveBeenCalledWith(expect.objectContaining({ department: "technology", offset: 0 }));
    fireEvent.change(screen.getByLabelText("Format"), { target: { value: "article" } });
    await waitFor(() => expect(mocks.magazine.feed).toHaveBeenLastCalledWith(expect.objectContaining({ format: "article", department: "technology" })));
  });

  it("shows real trending and latest shelves with their own open counts", async () => {
    mocks.magazine.feed.mockImplementation(({ limit }) => Promise.resolve({
      data: { items: [{ ...story, opens: limit === 48 ? 3 : 0 }], total: 1 },
    }));
    route(<MagazineDiscover />, "/magazine/discover", "/magazine/discover");
    expect(await screen.findByText("3 opens")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What readers are opening." })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Fresh from the desks." })).toBeInTheDocument();
    expect(mocks.magazine.feed).toHaveBeenCalledWith({ limit: 48 });
  });

  it("keeps the filtered index usable when the editorial shelves fail", async () => {
    mocks.magazine.feed.mockImplementation(({ limit }) => limit === 48
      ? Promise.reject({ response: { data: { detail: "Shelves unavailable" } } })
      : Promise.resolve({ data: { items: [story], total: 1 } }));
    route(<MagazineDiscover />, "/magazine/discover", "/magazine/discover");
    expect(await screen.findByText("Shelves unavailable")).toBeInTheDocument();
    expect(await screen.findAllByText("A hybrid editorial story")).not.toHaveLength(0);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("follows a real writer through the existing account", async () => {
    mocks.auth.token = "reader-token";
    mocks.auth.vendor = { vendor_handle: "reader" };
    mocks.magazine.creators.mockResolvedValue({ data: { items: [creator], total: 1 } });
    route(<MagazineWriters />, "/magazine/writers", "/magazine/writers");
    expect(await screen.findByText("Amina Writer")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Follow" }));
    await waitFor(() => expect(mocks.magazine.follow).toHaveBeenCalledWith("writer"));
  });

  it("shows saved readings and followed writers from authenticated APIs", async () => {
    mocks.auth.token = "reader-token";
    mocks.auth.vendor = { vendor_handle: "reader" };
    mocks.magazine.bookmarks.mockResolvedValue({ data: { items: [story] } });
    mocks.magazine.following.mockResolvedValue({ data: { items: [{ ...creator, following: true }] } });
    route(<MagazineLibrary />, "/magazine/saved", "/magazine/saved");
    expect(await screen.findAllByText("A hybrid editorial story")).not.toHaveLength(0);
    expect(await screen.findByText("Followed writers")).toBeInTheDocument();
    expect(mocks.magazine.bookmarks).toHaveBeenCalled();
    expect(mocks.magazine.following).toHaveBeenCalled();
  });

  it("shows real reward evidence on the shared Wasta account surface", async () => {
    mocks.auth.token = "writer-token";
    mocks.auth.vendor = { vendor_handle: "writer", business_name: "Amina Writer" };
    mocks.magazine.mine.mockResolvedValue({ data: { items: [story] } });
    mocks.earnings.me.mockResolvedValue({ data: { commissions: { reward_points: 75, magazine_reward_points: 50, accepted_magazine_contributions: 1 } } });
    route(<MagazineAccount />, "/magazine/account", "/magazine/account");
    expect(await screen.findByText("Accepted contributions, not clicks.")).toBeInTheDocument();
    expect(screen.getByText("75")).toBeInTheDocument();
    expect(screen.getByText("50 magazine points in the current total")).toBeInTheDocument();
  });

  it("does not claim an empty reward history when reward APIs fail", async () => {
    mocks.auth.token = "writer-token";
    mocks.auth.vendor = { vendor_handle: "writer" };
    mocks.earnings.me.mockRejectedValue({ response: { data: { detail: "Reward service unavailable" } } });
    route(<MagazineAccount />, "/magazine/account", "/magazine/account");
    expect(await screen.findByText("Reward service unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/No accepted magazine contributions yet/)).not.toBeInTheDocument();
  });

  it("keeps owner drafts on the private work destination", async () => {
    mocks.auth.token = "writer-token";
    mocks.auth.vendor = { vendor_handle: "writer" };
    const draft = { ...story, id: "draft-1", slug: "private-draft", title: "Private draft", status: "draft" };
    mocks.magazine.mine.mockResolvedValue({ data: { items: [story, draft] } });
    route(<MagazineMine />, "/magazine/mine", "/magazine/mine");
    expect(await screen.findByText("Private draft")).toBeInTheDocument();
    const published = screen.getByRole("region", { name: "Published work" });
    expect(within(published).queryByText("Private draft")).not.toBeInTheDocument();
  });
});

describe("hybrid reader and local history", () => {
  it("uses the reading estimate derived from the stored publication", () => {
    expect(readingMinutes({ ...story, reading_minutes: 7 })).toBe(7);
  });

  it("records only published metadata locally and can clear it", () => {
    recordReading(story, "device");
    expect(loadReadingHistory("device")).toHaveLength(1);
    recordReading({ ...story, slug: "private-draft", status: "draft" }, "device");
    expect(loadReadingHistory("device")).toHaveLength(1);
    clearReadingHistory("device");
    expect(loadReadingHistory("device")).toEqual([]);
  });

  it("moves between comic panels and opens a closable full-screen reader", async () => {
    const comic = {
      ...story, slug: "comic-episode", title: "A comic episode", format: "comic", department: "comics",
      slides: [
        { kind: "cover", heading: "A comic episode" },
        { kind: "media", media_url: "/static/panel-one.jpg", heading: "First panel" },
        { kind: "media", media_url: "/static/panel-two.jpg", heading: "Second panel" },
      ],
    };
    mocks.magazine.read.mockResolvedValue({ data: comic });
    route(<MagazineReader />, "/magazine/comic-episode", "/magazine/:slug");
    expect(await screen.findByTestId("comic-panel-reader")).toHaveTextContent("Panel 1 / 2");
    fireEvent.click(screen.getByRole("button", { name: "Next panel" }));
    expect(screen.getByTestId("comic-panel-reader")).toHaveTextContent("Panel 2 / 2");
    fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
    const dialog = await screen.findByRole("dialog", { name: "Full-screen comic reader" });
    expect(within(dialog).getByRole("button", { name: "Close full screen" })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close full screen" }));
    expect(screen.queryByRole("dialog", { name: "Full-screen comic reader" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Full screen" })).toHaveFocus();
  });
});
