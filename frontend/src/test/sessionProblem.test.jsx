/**
 * A SESSION THAT COULD NOT BE CHECKED IS A SCREEN, NOT A SPINNER.
 *
 * The token on the device was fine; the server did not answer. Bouncing that
 * person to the sign-in form reads as "my password doesn't work", so the gate
 * shows this instead: what kind of failure it was, the server's own words
 * folded away for whoever has to fix it, and the one action that can help.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// The store first: it is the module that starts the `@/lib/api` ↔ store import
// cycle, and a mock factory that calls `importOriginal()` only sees its own
// mock on the side of that cycle where the cycle began.
import { useAuthStore } from "@/stores/authStore";
import { SessionProblem } from "@/App";

const mocks = vi.hoisted(() => ({ me: vi.fn(), refresh: vi.fn() }));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    authAPI: { ...actual.authAPI, refresh: mocks.refresh },
    vendorAPI: { ...actual.vendorAPI, me: mocks.me },
  };
});

const ME = { id: "v-1", business_name: "Mama Mboga Fresh", vendor_handle: "mama_mboga" };

const answered = (status, data) => ({ response: { status, data } });
const timeoutError = () => ({ isTimeout: true, code: "ECONNABORTED", message: "timeout of 15000ms exceeded" });

const CLEAN = {
  token: "t",
  refreshToken: "r",
  vendor: null,
  ready: true,
  loading: false,
  slow: false,
  authError: null,
  authFailure: null,
  endedReason: null,
  lastIdentifier: null,
};

beforeEach(() => {
  localStorage.clear();
  useAuthStore.setState(CLEAN);
  mocks.me.mockReset();
  mocks.refresh.mockReset();
});

describe("SessionProblem", () => {
  it("names the kind of failure, and keeps the server's words behind a disclosure", async () => {
    mocks.me.mockRejectedValue(
      answered(503, {
        detail: "The database is unavailable.",
        error: "connection timeout",
        hint: "Check DATABASE_URL on the deployment.",
      })
    );
    await useAuthStore.getState().fetchVendor();

    render(<SessionProblem />);

    expect(screen.getByRole("heading")).toHaveTextContent("The server hit a problem");
    expect(screen.getByText(/couldn't build your profile/)).toBeInTheDocument();

    const disclosure = screen.getByText("What the server said").closest("details");
    expect(disclosure).not.toHaveAttribute("open");
    fireEvent.click(screen.getByText("What the server said"));
    expect(disclosure).toHaveTextContent("DATABASE_URL");
  });

  it("offers the one action that can help, and says when it is already trying", async () => {
    let release;
    mocks.me
      .mockRejectedValueOnce(timeoutError())
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve({ data: ME });
          })
      );
    render(<SessionProblem />);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    // A retry is the same request, so it is asked twice when the first attempt
    // times out — and the button says so rather than looking frozen.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Trying again/ })).toBeDisabled()
    );

    release();
    await waitFor(() => expect(useAuthStore.getState().vendor).toEqual(ME));
  });

  it("does not invent a disclosure when the server said nothing more", () => {
    useAuthStore.setState({
      authError:
        "You're signed in, but this account isn't allowed to open the network view. Your session is still valid.",
      authFailure: {
        kind: "forbidden",
        status: 403,
        title: "This account isn't allowed to open the network view",
        description:
          "Your session is still valid. Signing out and using an account with access is the way forward.",
        technical: null,
        retryable: false,
      },
    });
    render(<SessionProblem />);

    expect(screen.getByRole("heading")).toHaveTextContent(
      "This account isn't allowed to open the network view"
    );
    expect(screen.queryByText("What the server said")).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });
});
