import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The composer, driven the way a publisher does it: pick a template, attach
 * the thing they already have, write, preview, publish. The assertions are
 * about guidance and consequences — nothing pre-written is published, the
 * server's own button text is not treated as the publisher's words, and the
 * record is named exactly when something is missing.
 */

const api = vi.hoisted(() => ({
  templates: vi.fn(), subjects: vi.fn(),
  create: vi.fn(), update: vi.fn(), publish: vi.fn(), read: vi.fn(),
}));
const auth = vi.hoisted(() => ({ vendor: { business_name: "Amina Otieno" }, token: "token" }));
const navigate = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/api", () => ({
  editionsAPI: api,
  apiError: (err, fallback) => err?.response?.data?.detail || fallback,
}));
vi.mock("@/stores/authStore", () => ({ useAuthStore: (selector) => selector(auth) }));
vi.mock("react-router-dom", async () => {
  const real = await vi.importActual("react-router-dom");
  return { ...real, useNavigate: () => navigate };
});
vi.mock("@/components/ui/Toast", () => ({ toast }));

import EditionComposerPage from "@/pages/editions/EditionComposerPage";

const story = {
  key: "story", name: "A story", summary: "Tell people something worth knowing.",
  attachment: "Nothing — a story stands on its own", subject_kind: "story",
  slides: [
    { kind: "cover", heading: "Your headline", prompt: "One line people will remember." },
    { kind: "story", heading: "What happened", prompt: "Say it in a few sentences." },
    { kind: "action", heading: "What to do next", cta_label: "Open Wasta", prompt: "Ask for one thing." },
  ],
};
const event = {
  key: "event", name: "An event", summary: "Introduce an event you are hosting.",
  attachment: "event", subject_kind: "event",
  slides: [
    { kind: "cover", heading: "Name of the event", prompt: "One line." },
    { kind: "action", heading: "Save your place", cta_label: "See the event", prompt: "One ask." },
  ],
};

const record = {
  id: "ed-1", slug: "come-with-us", title: "Come with us", summary: "", category: "event",
  template: "event", cover_url: null, cover_tone: "forest", destination_url: "",
  subject: {
    kind: "event", id: "ev-1", title: "Sourcing trip", subtitle: "Sat 12 Dec", facts: [],
    url: "/e/trip/site", cta: "See the event", state: "live",
  },
  slides: [
    { kind: "cover", heading: "Come with us" },
    { kind: "action", heading: "Save your place", cta_label: "See the event", cta_url: "/e/trip/site" },
  ],
};

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  navigate.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  api.templates.mockResolvedValue({ data: { templates: [story, event] } });
  api.subjects.mockResolvedValue({ data: { events: [{ id: "ev-1", title: "Sourcing trip", subtitle: "Sat 12 Dec", facts: [], url: "/e/trip/site", cta: "See the event", state: "live" }] } });
  api.create.mockResolvedValue({ data: record });
  api.update.mockResolvedValue({ data: record });
  api.publish.mockResolvedValue({ data: record });
  api.read.mockResolvedValue({ data: record });
});

afterEach(() => vi.useRealTimers());

const open = (path = "/editions/new") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/editions/new" element={<EditionComposerPage />} />
        <Route path="/editions/:slug/edit" element={<EditionComposerPage />} />
      </Routes>
    </MemoryRouter>
  );
const chooseTemplate = async (name) => {
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(name) }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
};

async function pickEventTemplate() {
  await chooseTemplate("An event");
}

async function attachSourcingTrip() {
  const trip = await screen.findByRole("radio", { name: /Sourcing trip/ });
  fireEvent.click(trip);
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
}

describe("creating an edition", () => {
  it("lets a publisher choose a template and attach the event they already run", async () => {
    open();
    expect(await screen.findByText("What are you publishing?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /A story/ })).toBeInTheDocument();
    await pickEventTemplate();

    // The picker offers their own records, with their live facts — never a
    // second copy of them to keep up to date.
    expect(screen.getByRole("heading", { name: "Which event is this about?" })).toBeInTheDocument();
    const trip = await screen.findByRole("radio", { name: /Sourcing trip/ });
    expect(trip.parentElement).toHaveTextContent("Sat 12 Dec");
    expect(screen.getByText("Its date, place, price and numbers are read from the record itself, so you never type them here.")).toBeInTheDocument();
    fireEvent.click(trip);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByRole("textbox", { name: /Title/ })).toHaveValue("");
    expect(api.subjects).toHaveBeenCalledTimes(1);
  });

  it("arrives at the right step when a template is named in the link", async () => {
    open("/editions/new?template=event");
    expect(await screen.findByRole("heading", { name: "Which event is this about?" })).toBeInTheDocument();
    // The steps are the template's: an event edition has an Attach step, a
    // story does not.
    expect(screen.getByRole("button", { name: "2 · Attach" })).toBeInTheDocument();
    // An unknown name is not an error: it simply asks, as an empty link does.
    cleanup();
    open("/editions/new?template=nonsense");
    expect(await screen.findByText("What are you publishing?")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "2 · Attach" })).toBeNull();
  });

  it("starts every slide empty, with the template's heading as guidance", async () => {
    open();
    await chooseTemplate("A story");

    expect(screen.getByRole("textbox", { name: /Title/ })).toHaveValue("");
    expect(screen.getByText("One line people will remember.")).toBeInTheDocument();
    expect(screen.getByText("Say it in a few sentences.")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("What happened")).toHaveValue("");
    expect(screen.getAllByRole("textbox", { name: "Heading" }).map((field) => field.value)).toEqual(["", ""]);
    // The closing slide keeps the template's working button — a default, not
    // example prose — so a story can be published the moment it is written.
    expect(screen.getByRole("textbox", { name: "Button label" })).toHaveValue("Open Wasta");
    expect(screen.getByRole("textbox", { name: "Where it goes" })).toHaveValue("/");
  });

  it("keeps a draft with only a title, and names the empty slide when publishing", async () => {
    open();
    await chooseTemplate("A story");
    fireEvent.change(screen.getByRole("textbox", { name: /Title/ }), { target: { value: "How we buy maize" } });

    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    const [payload] = api.create.mock.calls[0];
    expect(payload).toMatchObject({ template: "story", title: "How we buy maize", publish: false });
    expect(payload.slides).toHaveLength(3);
    // Nothing the publisher did not write is stored as their words, and the
    // composer's guidance is not stored at all.
    expect(payload.slides.slice(0, 2).every((s) => !s.heading && !s.body && !s.cta_label)).toBe(true);
    expect(payload.slides[2]).toEqual({
      kind: "action", heading: "", body: "", bullets: [], media_url: null, media_kind: null,
      cta_label: "Open Wasta", cta_url: "/", note: "",
    });
    expect(toast.success).toHaveBeenCalledWith("Saved.");

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    fireEvent.click(await screen.findByRole("button", { name: "Publish" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Slide 2 is empty — add a heading, some words, a list or a file.");
    expect(api.publish).not.toHaveBeenCalled();
  });

  it("publishes what was written, and opens it", async () => {
    open();
    await chooseTemplate("A story");
    fireEvent.change(screen.getByRole("textbox", { name: /Title/ }), { target: { value: "How we buy maize" } });
    fireEvent.change(screen.getByPlaceholderText("What happened"), { target: { value: "We order together and pay less." } });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByRole("group", { name: "How we buy maize" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(api.publish).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith("Published.");
    expect(navigate).toHaveBeenCalledWith("/editions/come-with-us");
  });

  it("will not let an event edition through with nothing attached", async () => {
    open();
    await pickEventTemplate();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose the event this edition is about.");
    fireEvent.click(screen.getByRole("button", { name: "2 · Attach" }));
    await attachSourcingTrip();
    expect(screen.getByRole("textbox", { name: /Title/ })).toBeInTheDocument();
  });
});

describe("editing an edition", () => {
  it("loads the record, leaves its own button text alone, and saves in place", async () => {
    open("/editions/come-with-us/edit");
    await waitFor(() => expect(api.read).toHaveBeenCalledWith("come-with-us"));
    expect(await screen.findByRole("textbox", { name: /Title/ })).toHaveValue("Come with us");
    expect(screen.getByRole("textbox", { name: "Heading" })).toHaveValue("Save your place");

    fireEvent.change(screen.getByRole("textbox", { name: /Title/ }), { target: { value: "Come with us this Saturday" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    expect(api.update).toHaveBeenCalledWith("ed-1", expect.objectContaining({ title: "Come with us this Saturday" }));
    expect(api.create).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("Saved.");
  });

  it("does not offer a server-filled button as something to re-type", async () => {
    // The record's own CTA is resolved at read time and would otherwise be
    // saved back as the publisher's words, freezing the live label.
    open("/editions/come-with-us/edit");
    const label = await screen.findByRole("textbox", { name: /Button label/ });
    expect(label).toHaveValue("");
    // The record's own button text is shown as the placeholder, so the publisher
    // can see what it will say without it becoming their words.
    expect(label).toHaveAttribute("placeholder", "See the event");
    fireEvent.change(screen.getByRole("textbox", { name: /Title/ }), { target: { value: "Come with us" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    const [, payload] = api.update.mock.calls[0];
    expect(payload.slides.at(-1)).toMatchObject({ kind: "action", cta_label: "" });
  });

  it("tells a stranger that this one is not theirs to edit", async () => {
    api.read.mockRejectedValue({ response: { status: 403 } });
    open("/editions/someone-elses/edit");
    expect(await screen.findByRole("alert")).toHaveTextContent("The composer could not be opened.");
  });
});
