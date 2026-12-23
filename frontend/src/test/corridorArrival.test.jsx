import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

vi.mock("@/lib/api", () => ({
  corridorAPI: { nextRun: vi.fn() },
}));

import { corridorAPI } from "@/lib/api";
import CorridorArrival from "@/components/listings/CorridorArrival";
import { useAuthStore } from "@/stores/authStore";
import { useOutsideStore } from "@/stores/outsideStore";

/**
 * THE CORRIDOR DELIVERY ETA — "arrives via the Friday run". The next open
 * run taking orders that serves the buyer's own corridor, read from the same
 * point home's "around you" shelf trusts. { available: false } renders
 * nothing rather than promising a date it cannot stand behind, and an
 * account whose point names no region never fetches at all.
 */

const NEXT = {
  available: true,
  run_id: "r-1",
  title: "Daraja Mbili — weekly supply run",
  market_name: "Daraja Mbili",
  market_city: "Kisumu",
  run_date: "2027-01-16",
  order_deadline: "2027-01-15T12:00:00",
  arrival_phrase: "Arrives via the Saturday run",
  scope_label: "Nyanza",
};

beforeEach(() => {
  corridorAPI.nextRun.mockReset();
  useOutsideStore.setState({ location: null });
  useAuthStore.setState({ vendor: null });
});

describe("the corridor delivery ETA", () => {
  it("names the next run taking orders for the buyer's corridor", async () => {
    useOutsideStore.setState({ location: { lat: -0.09, lng: 34.76, label: "Kisumu", source: "chosen" } });
    corridorAPI.nextRun.mockResolvedValue({ data: NEXT });

    render(<CorridorArrival />);

    const card = await screen.findByTestId("corridor-arrival");
    expect(card).toHaveTextContent("When it can reach you");
    expect(card).toHaveTextContent("Arrives via the Saturday run");
    expect(card).toHaveTextContent("Daraja Mbili — weekly supply run");
    expect(card).toHaveTextContent("buys at Daraja Mbili, Kisumu");
    expect(card).toHaveTextContent("Orders close 15 Jan.");
    expect(card).toHaveTextContent("carries goods into Nyanza");
    expect(corridorAPI.nextRun).toHaveBeenCalledWith("nyanza");
  });

  it("renders nothing when no run is taking orders for the corridor", async () => {
    useOutsideStore.setState({ location: { lat: -0.09, lng: 34.76, label: "Kisumu", source: "chosen" } });
    corridorAPI.nextRun.mockResolvedValue({ data: { available: false, reason: "No run is taking orders for this corridor yet." } });

    render(<CorridorArrival />);

    await waitFor(() => expect(corridorAPI.nextRun).toHaveBeenCalled());
    expect(screen.queryByTestId("corridor-arrival")).not.toBeInTheDocument();
  });

  it("never fetches — and never promises a date — when the buyer's point names no region", async () => {
    render(<CorridorArrival />);
    expect(screen.queryByTestId("corridor-arrival")).not.toBeInTheDocument();
    expect(corridorAPI.nextRun).not.toHaveBeenCalled();
  });

  it("falls back to the account's business address, exactly like home's around-you shelf", async () => {
    useAuthStore.setState({ vendor: { vendor_handle: "duka", physical_location: "Kondele, Kisumu" } });
    corridorAPI.nextRun.mockResolvedValue({ data: NEXT });

    render(<CorridorArrival />);

    await screen.findByTestId("corridor-arrival");
    expect(corridorAPI.nextRun).toHaveBeenCalledWith("nyanza");
  });

  it("says nothing when the corridor read itself fails", async () => {
    useOutsideStore.setState({ location: { lat: -0.09, lng: 34.76, label: "Kisumu", source: "chosen" } });
    corridorAPI.nextRun.mockRejectedValue(new Error("network"));

    render(<CorridorArrival />);

    await waitFor(() => expect(corridorAPI.nextRun).toHaveBeenCalled());
    expect(screen.queryByTestId("corridor-arrival")).not.toBeInTheDocument();
  });
});
