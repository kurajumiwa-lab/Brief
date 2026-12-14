import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import RequestComposer from "@/components/requests/RequestComposer";

/**
 * The ask-a-price sheet: the competitor's aura applied to our professional
 * flow. What these pin:
 *
 *   · the expectation is set in words before anyone types;
 *   · the request posts through the same requestsAPI as always;
 *   · the promise under the button is trade records — not a scrolling chat.
 */

vi.mock("@/lib/api", () => ({
  requestsAPI: { create: vi.fn() },
  passportAPI: { catalog: vi.fn().mockResolvedValue({ data: { claims: [] } }) },
  apiError: (_err, fallback) => fallback,
}));

vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) => selector({ vendor: { physical_location: "Kisumu" }, token: "t" }),
}));

vi.mock("@/components/ui/Toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

function renderComposer(props = {}) {
  return render(
    <MemoryRouter>
      <RequestComposer open onClose={() => {}} {...props} />
    </MemoryRouter>,
  );
}

describe("the ask-a-price sheet", () => {
  it("sets the expectation in words before anyone types", () => {
    renderComposer();
    expect(screen.getByRole("heading", { name: "Ask for a price" })).toBeInTheDocument();
    expect(screen.getByText(/Nearby businesses reply with a rate/)).toBeInTheDocument();
    expect(screen.getByText(/you can negotiate before you commit/)).toBeInTheDocument();
  });

  it("sends the request and promises records, not a scrolling chat", async () => {
    const { requestsAPI } = await import("@/lib/api");
    requestsAPI.create.mockResolvedValue({ data: { id: "req-1" } });
    const onPosted = vi.fn();
    renderComposer({ onPosted });

    fireEvent.change(screen.getByPlaceholderText(/E\.g\. 20 bags/), {
      target: { value: "20 bags of maize flour for Friday" },
    });
    fireEvent.change(screen.getByPlaceholderText("Town, market or neighbourhood"), {
      target: { value: "Kondele" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask for a price" }));

    await waitFor(() => expect(requestsAPI.create).toHaveBeenCalled());
    expect(requestsAPI.create).toHaveBeenCalledWith(
      expect.objectContaining({
        request_type: "stock",
        description: "20 bags of maize flour for Friday",
        location: "Kondele",
      }),
    );
    expect(onPosted).toHaveBeenCalledWith({ id: "req-1" });
    expect(screen.getByText(/live in your books/)).toBeInTheDocument();
  });
});
