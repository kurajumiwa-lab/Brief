import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const body = vi.hoisted(() => ({
  lymph: vi.fn(() => Promise.resolve({ data: [] })),
  resolveLymph: vi.fn(() => Promise.resolve({ data: {} })),
  reviewDuty: vi.fn(() => Promise.resolve({ data: { duty: "open", reason: "Both strands make the helix — a short honest note from you completes it.", draft_optional: false } })),
  raiseAlarm: vi.fn(() => Promise.resolve({ data: { id: "a-1", status: "open" } })),
}));

vi.mock("@/lib/api", () => ({
  apiError: (e, f = "Error") => e?.message || f,
  bodyAPI: body,
}));

import LymphDesk from "@/components/body/LymphDesk";
import ReviewDuty from "@/components/body/ReviewDuty";

beforeEach(() => {
  vi.clearAllMocks();
  body.lymph.mockResolvedValue({ data: [] });
  body.reviewDuty.mockResolvedValue({ data: { duty: "open", reason: "Both strands make the helix — a short honest note from you completes it.", draft_optional: false } });
  body.raiseAlarm.mockResolvedValue({ data: { id: "a-1", status: "open" } });
});

describe("the lymphatic report on the creator's desk", () => {
  const FINDINGS = [
    { id: "f-1", signal: "stale_listing", state: "advice", headline: "Untouched line: “Maize flour 2kg”", advice: "Visible to the network and untouched for 40 days. Prices move — confirm the price, update the line, or let it rest by hiding it." },
    { id: "f-2", signal: "quiet_shelf", state: "flagged", headline: "Your shelf has been quiet", advice: "3 visible lines, none touched in 20 days." },
  ];

  it("drains in specifics — advice first, a flag only after the window", async () => {
    body.lymph.mockResolvedValue({ data: FINDINGS });
    render(<LymphDesk />);
    const desk = await screen.findByTestId("lymph-desk");
    expect(desk).toHaveTextContent("Quality drain");
    expect(screen.getAllByTestId("lymph-finding")).toHaveLength(2);
    expect(desk).toHaveTextContent("40 days");
    expect(desk).toHaveTextContent("Correction window passed");
    expect(desk).toHaveTextContent("You do the correcting.");
  });

  it("lets the creator mark a finding resolved — the lymph notes the fix", async () => {
    body.lymph.mockResolvedValue({ data: FINDINGS });
    render(<LymphDesk />);
    const buttons = await screen.findAllByRole("button", { name: "Mark resolved" });
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(body.resolveLymph).toHaveBeenCalledWith("f-1"));
  });

  it("says nothing at all when nothing is stagnant", async () => {
    const { container } = render(<LymphDesk />);
    await waitFor(() => expect(body.lymph).toHaveBeenCalled());
    expect(container.firstChild).toBeNull();
  });
});

describe("the DNA review duty in the trade completion flow", () => {
  it("speaks the helix's answer and offers the one loud alarm button", async () => {
    render(<ReviewDuty customerVendorId="buyer-1" />);
    const duty = await screen.findByTestId("review-duty");
    expect(duty).toHaveTextContent("The review helix");
    expect(screen.getByTestId("review-duty-reason")).toHaveTextContent("Both strands make the helix");
    expect(screen.getByRole("button", { name: /Raise an alarm about this customer/ })).toBeInTheDocument();
  });

  it("relieves the vendor when the customer already left a great review", async () => {
    body.reviewDuty.mockResolvedValue({ data: { duty: "relieved", reason: "The customer already left a great review — their strand carries this relationship.", draft_optional: true } });
    render(<ReviewDuty customerVendorId="buyer-1" />);
    const duty = await screen.findByTestId("review-duty");
    expect(duty).toHaveTextContent("their strand carries this relationship");
    expect(duty).toHaveTextContent("No duty on you here");
  });

  it("records an alarm with a reason — an immune record, never a public score", async () => {
    render(<ReviewDuty customerVendorId="buyer-1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Raise an alarm about this customer/ }));
    fireEvent.change(screen.getByLabelText(/What happened/), { target: { value: "no_show" } });
    fireEvent.click(screen.getByRole("button", { name: "Record the alarm" }));
    await waitFor(() => expect(body.raiseAlarm).toHaveBeenCalledWith({
      subject_vendor_id: "buyer-1",
      reason_key: "no_show",
      detail: undefined,
    }));
    expect(await screen.findByTestId("review-duty-raised")).toHaveTextContent("no public score moves");
  });

  it("stays silent when the duty cannot be read", async () => {
    body.reviewDuty.mockRejectedValue(new Error("offline"));
    const { container } = render(<ReviewDuty customerVendorId="buyer-1" />);
    await waitFor(() => expect(body.reviewDuty).toHaveBeenCalled());
    expect(container.firstChild).toBeNull();
  });
});
