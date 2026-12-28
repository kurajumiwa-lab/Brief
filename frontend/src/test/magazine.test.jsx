import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: { token: null, vendor: null },
  magazine: {
    feed: vi.fn(), read: vi.fn(), create: vi.fn(), update: vi.fn(), mine: vi.fn(),
    submit: vi.fn(), publish: vi.fn(), like: vi.fn(), bookmark: vi.fn(), comment: vi.fn(),
    report: vi.fn(), follow: vi.fn(), comics: vi.fn(), comic: vi.fn(), createComic: vi.fn(),
    updateComic: vi.fn(), reorderComic: vi.fn(), creators: vi.fn(), creator: vi.fn(),
    updateCreator: vi.fn(), bookmarks: vi.fn(), queue: vi.fn(), myRole: vi.fn(),
    grantRole: vi.fn(), review: vi.fn(), feature: vi.fn(), takedown: vi.fn(),
    revisions: vi.fn(), reports: vi.fn(), resolveReport: vi.fn(), departments: vi.fn(),
  },
  editions: { uploadMedia: vi.fn() },
}));

vi.mock("@/lib/api", () => ({
  magazineAPI: mocks.magazine,
  editionsAPI: mocks.editions,
  apiError: (error, fallback) => error?.response?.data?.detail || fallback,
}));
vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) => selector(mocks.auth),
}));

import MagazineHome from "@/pages/magazine/MagazineHome";
import MagazineReader from "@/pages/magazine/MagazineReader";
import MagazinePublish from "@/pages/magazine/MagazinePublish";
import MagazineSeriesPage from "@/pages/magazine/MagazineSeriesPage";
import CreatorProfilePage from "@/pages/magazine/CreatorProfilePage";
import EditorialDesk from "@/pages/magazine/EditorialDesk";
import { parseMagazineDate } from "@/lib/magazine";

const publication = {
  id: "edition-1", slug: "a-real-story", title: "A real story",
  summary: "A real summary", format: "article", department: "stories",
  department_label: "The Stories Desk", category: "story", category_label: "Story",
  cover_url: null, cover_tone: "forest", published_at: "2026-12-01T10:00:00",
  publisher: { handle: "author", name: "Amina Author" },
  creator: { handle: "author", name: "Amina Author", following: false },
  slides: [{ kind: "cover", heading: "A real story" }, { kind: "story", body: "A **bold** move and *quiet* care <img src=x onerror=alert(1)>" }],
  attribution: "Photograph by Amina O.", engagement: { likes: 0, bookmarks: 0, comments: 0, liked: false, bookmarked: false },
  comments: [], opens: 2, taps: 1,
};

function renderRoute(element, path, route) {
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={element} /></Routes></MemoryRouter>);
}

function renderTransitionRoute(element, path, route) {
  const router = createMemoryRouter([{ path: route, element }], { initialEntries: [path] });
  const view = render(<RouterProvider router={router} />);
  return { ...view, router };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.token = null;
  mocks.auth.vendor = null;
  mocks.magazine.feed.mockResolvedValue({ data: { items: [], total: 0 } });
  mocks.magazine.comics.mockResolvedValue({ data: { items: [] } });
  mocks.magazine.myRole.mockResolvedValue({ data: { role: "contributor", can_publish: true, can_review: false, can_admin: false } });
  mocks.magazine.mine.mockResolvedValue({ data: { items: [] } });
  mocks.magazine.queue.mockResolvedValue({ data: { items: [] } });
  mocks.magazine.reports.mockResolvedValue({ data: { items: [] } });
  mocks.magazine.revisions.mockResolvedValue({ data: { items: [] } });
});

describe("Wasta Magazine reading and discovery", () => {
  it("treats naive API timestamps as UTC rather than browser-local time", () => {
    expect(parseMagazineDate("2026-12-26T18:00:00")?.toISOString()).toBe("2026-12-26T18:00:00.000Z");
    expect(parseMagazineDate("2026-12-26T18:00:00Z")?.toISOString()).toBe("2026-12-26T18:00:00.000Z");
    expect(parseMagazineDate("not-a-date")).toBeNull();
  });

  it("loads real magazine records and searches through the magazine API", async () => {
    mocks.magazine.feed.mockResolvedValue({ data: { items: [publication], total: 1 } });
    render(<MemoryRouter><MagazineHome /></MemoryRouter>);
    expect(await screen.findAllByText("A real story")).not.toHaveLength(0);
    expect(mocks.magazine.feed).toHaveBeenCalledWith(expect.objectContaining({ limit: 48 }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search Wasta Magazine" }), { target: { value: "market" } });
    fireEvent.click(screen.getByRole("button", { name: "Search the magazine" }));
    await waitFor(() => expect(mocks.magazine.feed).toHaveBeenLastCalledWith(expect.objectContaining({ q: "market" })));
  });

  it("keeps homepage shelves honest and ordered when no opening counts exist", async () => {
    mocks.magazine.feed.mockResolvedValue({ data: { items: [
      { ...publication, opens: 0, featured: true },
      { ...publication, id: "edition-2", slug: "second-story", title: "A second real story", opens: 0 },
      { ...publication, id: "edition-3", slug: "third-story", title: "A third real story", opens: 0 },
    ], total: 3 } });
    mocks.magazine.comics.mockResolvedValue({ data: { items: [{
      id: "series-1", title: "The Nairobi Express", cover_url: null, episode_count: 1,
      creator: { name: "Amina Author" },
    }] } });
    render(<MemoryRouter><MagazineHome /></MemoryRouter>);
    expect(await screen.findAllByText("A real story")).not.toHaveLength(0);
    expect(screen.getByText(/No opening counts are available yet/)).toBeInTheDocument();
    expect(screen.getByText("Contributor spotlight")).toBeInTheDocument();
    expect(screen.queryByText("Featured contributors")).not.toBeInTheDocument();
    const rail = screen.getByRole("complementary", { name: "More from the issue" });
    expect(within(rail).getByText("More from the issue")).toBeInTheDocument();
    expect(within(rail).getByText("A second real story")).toBeInTheDocument();
    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent);
    const ordered = [
      "Find your way into the story.", "What readers are opening.",
      "Fresh from the desks.", "Series worth following.",
    ].map((label) => headings.indexOf(label));
    expect(ordered).toEqual([...ordered].sort((a, b) => a - b));
    expect(ordered.every((index) => index >= 0)).toBe(true);
    expect(screen.getByRole("link", { name: /The Nairobi Express/ }).className).toContain("flex-col");
  });

  it("renders formatted text as text, shows attribution, and submits a private report", async () => {
    mocks.auth.token = "reader-token";
    mocks.auth.vendor = { vendor_handle: "reader" };
    mocks.magazine.read.mockResolvedValue({ data: publication });
    mocks.magazine.like.mockResolvedValue({ data: { active: true } });
    mocks.magazine.report.mockResolvedValue({ data: { id: "report-1", status: "open" } });
    renderRoute(<MagazineReader />, "/magazine/a-real-story", "/magazine/:slug");
    expect(await screen.findByRole("heading", { name: "A real story" })).toBeInTheDocument();
    expect(screen.getByText("bold")).toHaveProperty("tagName", "STRONG");
    expect(screen.getByText("quiet")).toHaveProperty("tagName", "EM");
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(screen.getByText(/Attribution: Photograph by Amina/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Like/ }));
    await waitFor(() => expect(mocks.magazine.like).toHaveBeenCalledWith("a-real-story"));
    fireEvent.click(screen.getByRole("button", { name: "Report" }));
    const form = await screen.findByTestId("report-publication");
    fireEvent.change(within(form).getByLabelText("Reason"), { target: { value: "copyright" } });
    fireEvent.change(within(form).getByLabelText("Details"), { target: { value: "Please check this image." } });
    fireEvent.click(within(form).getByRole("button", { name: "Send report" }));
    await waitFor(() => expect(mocks.magazine.report).toHaveBeenCalledWith("a-real-story", {
      reason: "copyright", details: "Please check this image.",
    }));
  });

  it("clears article metadata when an in-app reader navigation fails", async () => {
    mocks.magazine.read.mockImplementation((slug) => slug === "a-real-story"
      ? Promise.resolve({ data: { ...publication, cover_url: "/static/cover.jpg", status: "published" } })
      : Promise.reject({ response: { data: { detail: "Publication not found" } } }));
    const { router } = renderTransitionRoute(
      <MagazineReader />, "/magazine/a-real-story", "/magazine/:slug",
    );
    expect(await screen.findByRole("heading", { name: "A real story" })).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("A real story · Wasta Magazine"));
    expect(document.querySelector('meta[name="twitter:image"]')?.content).toBe("/static/cover.jpg");

    await act(async () => { await router.navigate("/magazine/missing-story"); });
    expect(await screen.findByRole("alert")).toHaveTextContent("Publication not found");
    await waitFor(() => expect(document.title).toBe("Publication unavailable · Wasta Magazine"));
    expect(document.querySelector('meta[property="og:type"]')?.content).toBe("website");
    expect(document.querySelector('meta[name="twitter:image"]')?.content).toBe("");
    expect(document.querySelector('script[type="application/ld+json"]')).toBeNull();
  });
});

describe("Wasta Magazine publishing and creator tools", () => {
  it("publishes structured scenes with attribution and permission metadata", async () => {
    mocks.magazine.create.mockResolvedValue({ data: { ...publication, status: "published" } });
    render(<MemoryRouter><MagazinePublish /></MemoryRouter>);
    fireEvent.change(screen.getByRole("textbox", { name: /^Title/ }), { target: { value: "A structured story" } });
    fireEvent.change(screen.getByLabelText("Short introduction"), { target: { value: "A short introduction" } });
    fireEvent.change(screen.getByLabelText("Main content"), { target: { value: "## A heading\nA **bold** paragraph.\n\n- One\n- Two" } });
    fireEvent.change(screen.getByLabelText("Attribution or source credit"), { target: { value: "Source: Market Desk" } });
    fireEvent.change(screen.getByLabelText("Image permission"), { target: { value: "creator_owned" } });
    fireEvent.click(screen.getByLabelText(/I confirm that I have the rights/));
    fireEvent.click(screen.getByRole("button", { name: "Publish", exact: true }));
    await waitFor(() => expect(mocks.magazine.create).toHaveBeenCalled());
    const payload = mocks.magazine.create.mock.calls[0][0];
    expect(payload).toMatchObject({
      title: "A structured story", publish: true, attribution: "Source: Market Desk",
      image_permission: "creator_owned", rights_confirmed: true,
    });
    expect(payload.slides).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "story", heading: "A heading", body: "A **bold** paragraph." }),
      expect.objectContaining({ kind: "list", bullets: ["One", "Two"] }),
    ]));
  });

  it("does not arm automatic publication when saving a new draft", async () => {
    mocks.magazine.create.mockResolvedValue({ data: { ...publication, status: "draft", scheduled_for: null } });
    render(<MemoryRouter><MagazinePublish /></MemoryRouter>);
    fireEvent.change(screen.getByRole("textbox", { name: /^Title/ }), { target: { value: "An unscheduled draft" } });
    fireEvent.change(screen.getByLabelText("Schedule (optional)"), { target: { value: "2026-12-27T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(mocks.magazine.create).toHaveBeenCalled());
    expect(mocks.magazine.create.mock.calls[0][0]).toMatchObject({ publish: false, scheduled_for: null });
  });

  it("does not claim a published community edit is a private draft", async () => {
    const published = {
      ...publication,
      status: "published",
      publication_path: "community",
      review_status: "published",
      image_permission: "not_applicable",
      rights_confirmed: false,
      scheduled_for: null,
      tags: [],
    };
    mocks.magazine.mine.mockResolvedValue({ data: { items: [published] } });
    mocks.magazine.update.mockResolvedValue({ data: { ...published, title: "Updated public title" } });
    render(<MemoryRouter initialEntries={["/magazine/publish?edit=edition-1"]}><MagazinePublish /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: "Save changes" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Publish changes" })).toHaveLength(1);
    fireEvent.change(screen.getByRole("textbox", { name: /^Title/ }), { target: { value: "Updated public title" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Changes saved. The published reader is up to date.");
    expect(mocks.magazine.update).toHaveBeenCalled();
    expect(mocks.magazine.publish).not.toHaveBeenCalled();
  });

  it("edits a comic series and saves its reading order", async () => {
    mocks.auth.token = "creator-token";
    mocks.auth.vendor = { vendor_handle: "creator" };
    const series = {
      id: "series-1", title: "Original series", description: "Description", cover_url: null,
      status: "published", creator: { handle: "creator", name: "Creator" },
      viewer: { is_creator: true, can_review: false },
      episodes: [
        { ...publication, id: "episode-1", slug: "episode-one", title: "Episode one", episode_number: 1 },
        { ...publication, id: "episode-2", slug: "episode-two", title: "Episode two", episode_number: 2 },
      ],
    };
    mocks.magazine.comic.mockResolvedValue({ data: series });
    mocks.magazine.updateComic.mockResolvedValue({ data: { ...series, title: "Renamed series" } });
    mocks.magazine.reorderComic.mockResolvedValue({ data: { ...series, episodes: [series.episodes[1], series.episodes[0]] } });
    renderRoute(<MagazineSeriesPage />, "/magazine/comics/series-1", "/magazine/comics/:seriesId");
    expect(await screen.findByRole("heading", { name: "Original series" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit series" }));
    fireEvent.change(screen.getByRole("textbox", { name: /^Series title/ }), { target: { value: "Renamed series" } });
    fireEvent.click(screen.getByRole("button", { name: "Save series" }));
    await waitFor(() => expect(mocks.magazine.updateComic).toHaveBeenCalledWith("series-1", expect.objectContaining({ title: "Renamed series" })));
    fireEvent.click(screen.getByRole("button", { name: "Move Episode two up" }));
    await waitFor(() => expect(mocks.magazine.reorderComic).toHaveBeenCalledWith("series-1", ["episode-2", "episode-1"]));
  });

  it("updates a creator profile through the existing account", async () => {
    mocks.auth.token = "creator-token";
    mocks.auth.vendor = { vendor_handle: "creator" };
    const profile = {
      handle: "creator", name: "Creator", biography: "Old bio", avatar_url: null,
      contributor_category: "writer", listed: true, followers: 0, following: false, publications: 0,
    };
    mocks.magazine.creator.mockResolvedValue({ data: profile });
    mocks.magazine.updateCreator.mockResolvedValue({ data: { ...profile, biography: "New bio" } });
    renderRoute(<CreatorProfilePage />, "/magazine/creators/creator", "/magazine/creators/:handle");
    expect(await screen.findByRole("heading", { name: "Creator" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    fireEvent.change(screen.getByLabelText("Biography"), { target: { value: "New bio" } });
    fireEvent.click(screen.getByRole("button", { name: "Save creator profile" }));
    await waitFor(() => expect(mocks.magazine.updateCreator).toHaveBeenCalledWith(expect.objectContaining({ biography: "New bio" })));
  });
  it("uses the owner's private published list without exposing drafts", async () => {
    mocks.auth.token = "creator-token";
    mocks.auth.vendor = { vendor_handle: "creator" };
    const profile = {
      handle: "creator", name: "Creator", biography: "Own biography", avatar_url: null,
      contributor_category: "writer", listed: false, followers: 0, following: false, publications: 1,
    };
    mocks.magazine.creator.mockResolvedValue({ data: profile });
    mocks.magazine.mine.mockResolvedValue({ data: { items: [
      { ...publication, id: "published-own", slug: "published-own", title: "Published own work", status: "published" },
      { ...publication, id: "draft-own", slug: "draft-own", title: "Private draft", status: "draft" },
    ] } });
    renderRoute(<CreatorProfilePage />, "/magazine/creators/creator", "/magazine/creators/:handle");
    expect(await screen.findAllByText("Published own work")).not.toHaveLength(0);
    expect(screen.queryByText("Private draft")).not.toBeInTheDocument();
    expect(mocks.magazine.mine).toHaveBeenCalled();
    expect(mocks.magazine.feed).not.toHaveBeenCalled();
  });

  it("ignores a previous creator response after the handle changes", async () => {
    const firstProfile = deferred();
    const firstWorks = deferred();
    const secondProfile = deferred();
    const secondWorks = deferred();
    mocks.magazine.creator.mockImplementation((handle) => handle === "first" ? firstProfile.promise : secondProfile.promise);
    mocks.magazine.feed.mockImplementation(({ creator }) => creator === "first" ? firstWorks.promise : secondWorks.promise);
    const profile = (handle, name) => ({
      handle, name, biography: `${name} biography`, avatar_url: null,
      contributor_category: "writer", listed: true, followers: 0, following: false, publications: 0,
    });
    const { router } = renderTransitionRoute(
      <CreatorProfilePage />, "/magazine/creators/first", "/magazine/creators/:handle",
    );
    await waitFor(() => expect(mocks.magazine.creator).toHaveBeenCalledWith("first"));
    await act(async () => { await router.navigate("/magazine/creators/second"); });
    await waitFor(() => expect(mocks.magazine.creator).toHaveBeenCalledWith("second"));
    await act(async () => {
      secondProfile.resolve({ data: profile("second", "Second creator") });
      secondWorks.resolve({ data: { items: [], total: 0 } });
      await Promise.resolve();
    });
    expect(await screen.findByRole("heading", { name: "Second creator" })).toBeInTheDocument();
    await act(async () => {
      firstProfile.resolve({ data: profile("first", "First creator") });
      firstWorks.resolve({ data: { items: [], total: 0 } });
      await Promise.resolve();
    });
    expect(screen.queryByRole("heading", { name: "First creator" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Second creator" })).toBeInTheDocument();
  });

  it("ignores a previous comic response after the series route changes", async () => {
    const first = deferred();
    const second = deferred();
    mocks.magazine.comic.mockImplementation((id) => id === "series-1" ? first.promise : second.promise);
    const series = (id, title) => ({
      id, title, description: `${title} description`, cover_url: null, status: "published",
      creator: { handle: "creator", name: "Creator" }, viewer: { can_review: false }, episodes: [],
    });
    const { router } = renderTransitionRoute(
      <MagazineSeriesPage />, "/magazine/comics/series-1", "/magazine/comics/:seriesId",
    );
    await waitFor(() => expect(mocks.magazine.comic).toHaveBeenCalledWith("series-1"));
    await act(async () => { await router.navigate("/magazine/comics/series-2"); });
    await waitFor(() => expect(mocks.magazine.comic).toHaveBeenCalledWith("series-2"));
    await act(async () => {
      second.resolve({ data: series("series-2", "Second series") });
      await Promise.resolve();
    });
    expect(await screen.findByRole("heading", { name: "Second series" })).toBeInTheDocument();
    await act(async () => {
      first.resolve({ data: series("series-1", "First series") });
      await Promise.resolve();
    });
    expect(screen.queryByRole("heading", { name: "First series" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Second series" })).toBeInTheDocument();
  });
});

describe("Wasta Magazine editorial desk", () => {
  it("lets an editor approve a submission without exposing admin controls", async () => {
    mocks.auth.token = "editor-token";
    mocks.auth.vendor = { vendor_handle: "editor" };
    mocks.magazine.myRole.mockResolvedValue({ data: { role: "editor", can_publish: true, can_review: true, can_admin: false } });
    mocks.magazine.queue.mockResolvedValue({ data: { items: [{ ...publication, status: "draft", review_status: "received" }] } });
    mocks.magazine.review.mockResolvedValue({ data: { ...publication, status: "published" } });
    render(<MemoryRouter><EditorialDesk /></MemoryRouter>);
    expect(await screen.findByTestId("submission-item")).toBeInTheDocument();
    expect(screen.queryByText("Grant an editorial role")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve & publish" }));
    await waitFor(() => expect(mocks.magazine.review).toHaveBeenCalledWith("edition-1", expect.objectContaining({ decision: "approved", publish: true })));
  });
});
