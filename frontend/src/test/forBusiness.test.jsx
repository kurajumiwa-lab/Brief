import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const portfolio = vi.hoisted(() => ({
  networkPulse: vi.fn(() => Promise.resolve({ data: {} })),
}));

vi.mock("@/lib/api", () => ({
  portfolioAPI: portfolio,
}));

import ForBusinessPage from "@/pages/onboarding/ForBusinessPage";

beforeEach(() => {
  vi.clearAllMocks();
  portfolio.networkPulse.mockResolvedValue({ data: {} });
});

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/for-business"]}>
      <ForBusinessPage />
    </MemoryRouter>,
  );
}

describe("the onboarding edge — for your business", () => {
  it("speaks the leveling philosophy and the surprise, readable without an account", async () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "Your business. Leveled." })).toBeInTheDocument();
    expect(screen.getByTestId("for-business-surprise")).toHaveTextContent("Where you expected an invoice, there is none.");
    expect(screen.getByTestId("for-business-loop")).toHaveTextContent("Clients who work together");
    // Five promises, each naming a shipped feature.
    expect(screen.getByText("Your business page, free")).toBeInTheDocument();
    expect(screen.getByText("Your shelf, free")).toBeInTheDocument();
    expect(screen.getByText("A stand at the expo, free")).toBeInTheDocument();
    expect(screen.getByText("Reach that is leveled, not sold")).toBeInTheDocument();
    expect(screen.getByText("Your records, free")).toBeInTheDocument();
  });

  it("offers the free door and a share into WhatsApp", async () => {
    renderPage();
    const cta = screen.getByRole("link", { name: /Create my free account/ });
    expect(cta).toHaveAttribute("href", "/auth?mode=register");
    const share = screen.getByRole("link", { name: /Share with a business owner/ });
    expect(share.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(share.getAttribute("href")).toContain(encodeURIComponent("/for-business"));
  });

  it("renders real counts — and only the ones above zero", async () => {
    portfolio.networkPulse.mockResolvedValue({
      data: {
        businesses_with_visible_shelf: 12,
        runs_taking_orders: 0,
        free_expos_ahead: 1,
        stories_published: 0,
      },
    });
    renderPage();
    const counts = await screen.findByTestId("for-business-counts");
    expect(counts).toHaveTextContent("12 businesses trading with a visible shelf");
    expect(counts).toHaveTextContent("1 free expo stand ahead");
    expect(counts).not.toHaveTextContent("run");
    expect(counts).not.toHaveTextContent("stor");
  });

  it("never renders a zero as a number — the count block is silent when nothing counts", async () => {
    portfolio.networkPulse.mockResolvedValue({
      data: { businesses_with_visible_shelf: 0, runs_taking_orders: 0, free_expos_ahead: 0, stories_published: 0 },
    });
    renderPage();
    await waitFor(() => expect(portfolio.networkPulse).toHaveBeenCalled());
    expect(screen.queryByTestId("for-business-counts")).not.toBeInTheDocument();
  });

  it("stands without the pulse entirely — the promises need no numbers", async () => {
    portfolio.networkPulse.mockRejectedValue(new Error("offline"));
    renderPage();
    await waitFor(() => expect(portfolio.networkPulse).toHaveBeenCalled());
    expect(screen.queryByTestId("for-business-counts")).not.toBeInTheDocument();
    expect(screen.getByText("Your business page, free")).toBeInTheDocument();
  });
});
