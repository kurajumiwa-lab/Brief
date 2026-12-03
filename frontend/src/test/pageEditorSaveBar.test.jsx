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
  payment_type: "",
  payment_number: "",
  payment_account: "",
};

const mocks = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), update: vi.fn(), offerings: vi.fn(), createOffering: vi.fn(), removeOffering: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  businessPagesAPI: { list: mocks.list, create: mocks.create, update: mocks.update, offerings: mocks.offerings, createOffering: mocks.createOffering, removeOffering: mocks.removeOffering },
  fileAPI: { upload: vi.fn() },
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

vi.mock("@/components/regions/RegionsGrid", () => ({
  RegionCard: () => <div data-testid="region-card" />,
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
    mocks.update.mockResolvedValue({ data: { ...page, phone: "0711111111" } });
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
    renderEditor();
    const selector = await screen.findByLabelText("Active business page");
    fireEvent.change(selector, { target: { value: "page-2" } });
    const name = await screen.findByDisplayValue("Amina Bakery");
    expect(name).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Tagline (optional)"), { target: { value: "Bread every morning" } });
    fireEvent.click(screen.getByTestId("page-save"));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("page-2", expect.objectContaining({ tagline: "Bread every morning" })));
  });

  it("creates a second page with its own profile and switches the editor to it", async () => {
    setup(page);
    const created = { ...page, id: "page-3", name: "Amina Bakery", display_name: "Amina Bakery", handle: "amina-bakery", is_primary: false, description: "Fresh bread" };
    mocks.create.mockResolvedValue({ data: created });
    renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: "Add business page" }));
    fireEvent.change(screen.getAllByLabelText(/Business or service name/)[0], { target: { value: "Amina Bakery" } });
    fireEvent.change(screen.getAllByLabelText("Category")[0], { target: { value: "Bakery" } });
    fireEvent.change(screen.getByLabelText("Town / area"), { target: { value: "Kisumu" } });
    fireEvent.click(screen.getByRole("button", { name: "Create page" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ name: "Amina Bakery", category: "Bakery", location: "Kisumu" })));
    expect(await screen.findByDisplayValue("Amina Bakery")).toBeInTheDocument();
    expect(screen.getByLabelText("Active business page")).toHaveValue("page-3");
  });

  it("answers 'who can see this' in words before it offers a switch", async () => {
    setup(page);
    renderEditor();
    const card = await screen.findByTestId("page-visibility");
    expect(card).toHaveTextContent(/Anyone with the link/i);
    // Discovery is no longer a general directory: the sentence promises the
    // niche, and only the niche, which is the rule the panel exists to explain.
    expect(card).toHaveTextContent(/People browsing a niche in Explore/i);
    expect(card).toHaveTextContent(/never turns off/i);
  });

  it("says the discovery switch is off in words a person can act on", async () => {
    setup({ ...page, discoverable: false });
    renderEditor();
    const card = await screen.findByTestId("page-visibility");
    expect(card).toHaveTextContent(/Not discoverable in Explore/i);
    expect(card).toHaveTextContent(/only the direct link works/i);
  });

  it("marks the discovery toggle as its own immediate save, and keeps the bar clean", async () => {
    setup(page);
    mocks.update.mockResolvedValue({ data: { ...page, discoverable: false } });
    renderEditor();
    const toggle = await screen.findByTestId("page-discoverable");
    fireEvent.click(toggle);
    expect(screen.getByText(/Saves the moment you tick it/i)).toBeInTheDocument();
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("page-1", { discoverable: false }));
    // an instant save must not leave the bar claiming there is more to save
    expect(screen.getByText("All changes saved")).toBeInTheDocument();
  });
});
