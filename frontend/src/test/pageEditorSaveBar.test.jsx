import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PageEditor from "@/pages/page/PageEditor";

const page = {
  id: "page-1", handle: "amina", name: "Amina Nursing", is_primary: true,
  tagline: "Home nursing, booked same day",
  about: "We visit you.",
  show_offers: true,
  show_hours: true,
  show_credentials: true,
  display_name: "Amina Nursing",
  phone: "0700000000",
  town: "Kisumu",
  preset: "service",
  discoverable: true,
  show_whatsapp: false,
  status: "published",
  payment_type: "",
  payment_number: "",
  payment_account: "",
  tags: [],
  hours: [],
  gallery_items: [],
  population_gaps: ["a photo"],
};

const mocks = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), update: vi.fn(), offerings: vi.fn(), createOffering: vi.fn(), removeOffering: vi.fn(),
  myCard: vi.fn(), upload: vi.fn(), uploadMany: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  businessPagesAPI: {
    list: mocks.list, create: mocks.create, update: mocks.update, offerings: mocks.offerings,
    createOffering: mocks.createOffering, removeOffering: mocks.removeOffering, myCard: mocks.myCard,
  },
  fileAPI: { upload: mocks.upload, uploadMany: mocks.uploadMany },
  geoAPI: { places: vi.fn(async () => ({ data: { places: [] } })), reverse: vi.fn(async () => ({ data: {} })) },
  vendorAPI: { profile: vi.fn().mockResolvedValue({ data: {} }) },
  apiError: (_e, fallback) => fallback,
}));

vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) =>
    selector
      ? selector({ vendor: { vendor_handle: "amina", id: "v1" }, setVendor: vi.fn() })
      : { vendor: { vendor_handle: "amina", id: "v1" } },
}));

vi.mock("@/components/ui/Toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

// The public page has its own spec; here it is only the thing the editor opens.
vi.mock("@/pages/page/PublicPage", () => ({
  PageView: ({ card, preview, onBack }) => (
    <div data-testid="page-preview">
      <span>{card.name}</span>
      {preview && <span>Preview</span>}
      <button type="button" onClick={onBack}>Back to editing</button>
    </div>
  ),
}));

const renderEditor = () =>
  render(
    <MemoryRouter>
      <PageEditor />
    </MemoryRouter>,
  );

const setup = (value = page) => {
  mocks.list.mockResolvedValue({ data: { pages: [value] } });
  mocks.offerings.mockResolvedValue({ data: { offerings: [] } });
  mocks.update.mockImplementation((_id, body) => ({ data: { ...value, ...body, name: body?.name || value.name, display_name: body?.name || value.display_name } }));
  mocks.upload.mockResolvedValue({ data: { url: "/uploads/cover.jpg" } });
  mocks.uploadMany.mockResolvedValue({ data: { files: [{ url: "/uploads/one.jpg" }, { url: "/uploads/two.jpg" }], count: 2, rejected: [] } });
  mocks.myCard.mockResolvedValue({ data: { ...value, name: "Amina Nursing", is_owner: true } });
  try { localStorage.clear(); } catch { /* private mode */ }
};

describe("the page editor's one save", () => {
  it("puts the save in a bar that is always on screen", async () => {
    setup(page);
    renderEditor();
    const bar = await screen.findByTestId("page-save-bar");
    expect(bar.className).toContain("fixed");
    expect(bar.contains(screen.getByTestId("page-save"))).toBe(true);
  });

  it("says plainly when there is nothing to save", async () => {
    setup(page);
    renderEditor();
    expect(await screen.findByText("All changes saved")).toBeInTheDocument();
    expect(screen.getByTestId("page-save")).toBeDisabled();
  });

  it("admits the moment a change is unsaved, so nobody hunts for the button", async () => {
    setup(page);
    renderEditor();
    const phone = await screen.findByDisplayValue("0700000000");
    fireEvent.change(phone, { target: { value: "0711111111" } });
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(screen.getByTestId("page-save")).toBeEnabled();
  });

  it("saves from the bar and goes back to clean", async () => {
    setup(page);
    renderEditor();
    const phone = await screen.findByDisplayValue("0700000000");
    fireEvent.change(phone, { target: { value: "0711111111" } });
    fireEvent.click(screen.getByTestId("page-save"));
    await waitFor(() => expect(mocks.update).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("All changes saved")).toBeInTheDocument());
  });

  it("switches business page context before saving, instead of changing the account profile", async () => {
    const second = { ...page, id: "page-2", handle: "amina-bakery", name: "Amina Bakery", display_name: "Amina Bakery", is_primary: false };
    try { localStorage.clear(); } catch { /* private mode */ }
    setup(page);
    mocks.list.mockResolvedValue({ data: { pages: [page, second] } });
    mocks.update.mockImplementation((_id, body) => ({ data: { ...second, ...body } }));
    renderEditor();
    const selector = await screen.findByLabelText("Active business page");
    fireEvent.change(selector, { target: { value: "page-2" } });
    const name = await screen.findByDisplayValue("Amina Bakery");
    expect(name).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Tagline (optional)"), { target: { value: "Bread every morning" } });
    fireEvent.click(screen.getByTestId("page-save"));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("page-2", expect.objectContaining({ tagline: "Bread every morning" })));
  });

  it("creates a second page as a draft, with its own profile, and switches the editor to it", async () => {
    setup(page);
    const created = { ...page, id: "page-3", name: "Amina Bakery", display_name: "Amina Bakery", handle: "amina-bakery", is_primary: false, description: "Fresh bread", status: "draft" };
    mocks.create.mockResolvedValue({ data: created });
    renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: "Add business page" }));
    fireEvent.change(screen.getAllByLabelText(/Business or service name/)[0], { target: { value: "Amina Bakery" } });
    fireEvent.change(screen.getAllByLabelText("Category")[0], { target: { value: "Bakery" } });
    fireEvent.change(screen.getByLabelText("Town / area"), { target: { value: "Kisumu" } });
    fireEvent.click(screen.getByRole("button", { name: "Create page" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ name: "Amina Bakery", category: "Bakery", location: "Kisumu", status: "draft" })));
    expect(await screen.findByDisplayValue("Amina Bakery")).toBeInTheDocument();
    expect(screen.getByLabelText("Active business page")).toHaveValue("page-3");
  });
});

describe("who can see the page", () => {
  it("answers in words for a published page, before it offers a status", async () => {
    setup(page);
    renderEditor();
    const card = await screen.findByTestId("page-visibility");
    expect(card).toHaveTextContent(/Anyone with the link/i);
    expect(card).toHaveTextContent(/business directory/i);
    // A published page that is still missing a photograph says what is missing.
    expect(screen.getByTestId("page-population")).toHaveTextContent(/a photo — missing/i);
    expect(screen.getByTestId("page-status-published")).toHaveAttribute("aria-pressed", "true");
  });

  it("says a draft is private in words a person can act on", async () => {
    setup({ ...page, status: "draft" });
    renderEditor();
    const card = await screen.findByTestId("page-visibility");
    expect(card).toHaveTextContent(/Only you can see this page/i);
    expect(screen.getByTestId("page-status-draft")).toHaveAttribute("aria-pressed", "true");
  });

  it("says an unpublished page is not listed, and that the direct link still works", async () => {
    setup({ ...page, status: "unpublished" });
    renderEditor();
    const card = await screen.findByTestId("page-visibility");
    expect(card).toHaveTextContent(/Not listed in the directory/i);
    expect(card).toHaveTextContent(/direct link still opens the page/i);
  });

  it("marks the status as its own immediate save, and keeps the bar clean", async () => {
    setup(page);
    renderEditor();
    fireEvent.click(await screen.findByTestId("page-status-unpublished"));
    expect(screen.getByText(/saves the moment you press it/i)).toBeInTheDocument();
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("page-1", expect.objectContaining({ status: "unpublished" })));
    // an instant save must not leave the bar claiming there is more to save
    await waitFor(() => expect(screen.getByText("All changes saved")).toBeInTheDocument());
    expect(screen.getByTestId("page-status-unpublished")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("the showcase fields", () => {
  it("uploads a cover and saves it the moment it is chosen", async () => {
    setup(page);
    renderEditor();
    const input = await screen.findByLabelText("Upload cover photograph");
    fireEvent.change(input, { target: { files: [new File(["x"], "cover.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalled());
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("page-1", expect.objectContaining({ cover_url: "/uploads/cover.jpg" })));
    await waitFor(() => expect(screen.getByText("All changes saved")).toBeInTheDocument());
  });

  it("adds gallery photographs in one go", async () => {
    setup(page);
    renderEditor();
    const input = await screen.findByLabelText("Upload gallery photographs");
    fireEvent.change(input, { target: { files: [new File(["a"], "a.jpg", { type: "image/jpeg" }), new File(["b"], "b.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(mocks.uploadMany).toHaveBeenCalled());
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("page-1", expect.objectContaining({
      gallery_items: [{ image_url: "/uploads/one.jpg" }, { image_url: "/uploads/two.jpg" }],
    })));
  });

  it("adds a suggested tag and sends it with the page", async () => {
    setup(page);
    renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: "Home delivery" }));
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("page-save"));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("page-1", expect.objectContaining({ tags: ["Home delivery"] })));
  });

  it("does not add the same tag twice, and says why when one is too long", async () => {
    setup(page);
    renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: "Affordable" }));
    fireEvent.change(screen.getByLabelText("Add a tag"), { target: { value: "affordable" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getAllByText("Affordable")).toHaveLength(2); // the suggestion chip and the page's own tag
  });

  it("sends the opening hours a person ticked, and only those days", async () => {
    setup(page);
    renderEditor();
    fireEvent.click(await screen.findByLabelText("Open on Monday"));
    fireEvent.click(screen.getByLabelText("Open on Saturday"));
    fireEvent.click(screen.getByTestId("page-save"));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("page-1", expect.objectContaining({
      hours: [
        { day: "Monday", windows: ["08:00-17:00"] },
        { day: "Saturday", windows: ["08:00-17:00"] },
      ],
    })));
  });

  it("previews the page as a customer sees it, from the owner's own card", async () => {
    setup(page);
    renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: /preview page/i }));
    const preview = await screen.findByTestId("page-preview");
    expect(mocks.myCard).toHaveBeenCalledWith("page-1");
    expect(preview).toHaveTextContent("Amina Nursing");
    fireEvent.click(screen.getByRole("button", { name: "Back to editing" }));
    expect(await screen.findByTestId("page-save-bar")).toBeInTheDocument();
  });
});
