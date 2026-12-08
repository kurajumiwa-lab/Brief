/**
 * A FAILED SIGN-IN IS A SCREEN, NOT A TOAST.
 *
 * The report was a phone on mobile data: the opening screen sat on its last
 * line while the server did not answer, and the only thing said afterwards was
 * a toast that was gone in four seconds. "Why can't I get in" is not a
 * four-second question.
 *
 * These specs pin what replaced it:
 *
 *   · the reason stays on the form until the next attempt, and it names the
 *     kind of failure rather than repeating the server's diagnostics
 *   · a fault on the server's side never reads as a problem with the account
 *   · a server that accepted the request and did not answer is asked once
 *     more — and the person is told that is what is happening
 *   · a request that got an answer is never repeated
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  login: vi.fn(),
  register: vi.fn(),
  refresh: vi.fn(),
  me: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    authAPI: {
      ...actual.authAPI,
      login: mocks.login,
      register: mocks.register,
      refresh: mocks.refresh,
    },
    vendorAPI: { ...actual.vendorAPI, me: mocks.me },
  };
});

vi.mock("@/components/ui/Toast", () => ({
  toast: mocks.toast,
  ToastProvider: () => null,
  default: mocks.toast,
}));

import AuthPage from "@/pages/auth/AuthPage";
import { useAuthStore } from "@/stores/authStore";
import { describeAuthFailure, FAILURE_KIND } from "@/lib/failure";
import { COLD_START_LABEL, FIRST_ATTEMPT_MS, SECOND_ATTEMPT_MS } from "@/lib/coldStart";

const ME = { id: "v-1", business_name: "Mama Mboga Fresh", vendor_handle: "mama_mboga" };

/** The server accepted the request and did not answer in time. */
const timeoutError = () => ({
  isTimeout: true,
  code: "ECONNABORTED",
  message: "timeout of 15000ms exceeded",
});

/** The server answered. */
const answered = (status, data) => ({ response: { status, data } });

const CLEAN = {
  token: null,
  refreshToken: null,
  vendor: null,
  ready: false,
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
  mocks.login.mockReset();
  mocks.register.mockReset();
  mocks.refresh.mockReset();
  mocks.me.mockReset();
  mocks.toast.success.mockReset();
  mocks.toast.error.mockReset();
});

const renderForm = () =>
  render(
    <MemoryRouter initialEntries={["/auth"]}>
      <AuthPage />
    </MemoryRouter>
  );

const submitSignIn = () => {
  fireEvent.change(screen.getByLabelText(/^Email or handle/), { target: { value: "mama_mboga" } });
  fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "Secret123" } });
  fireEvent.click(screen.getByRole("button", { name: /Sign in to your network/ }));
};

describe("describeAuthFailure", () => {
  it("keeps the server's own words when the server is explaining a rule", () => {
    const failure = describeAuthFailure(answered(401, { detail: "Invalid credentials" }));
    expect(failure.title).toBe("Couldn't sign in");
    expect(failure.description).toBe("Invalid credentials");
    expect(failure.retryable).toBe(false);
  });

  it("offers a retry for a lockout, which lifts by itself, and none for a wrong password", () => {
    const locked = describeAuthFailure(
      answered(429, { detail: "Too many failed login attempts. Try again in 15 minutes." })
    );
    expect(locked.description).toMatch(/Too many failed login attempts/);
    expect(locked.retryable).toBe(true);
    expect(describeAuthFailure(answered(401, { detail: "Invalid credentials" })).retryable).toBe(false);
  });

  it("never describes a 5xx in the server's words, and never blames the account", () => {
    const failure = describeAuthFailure(
      answered(503, {
        detail: "The database is unavailable. Sign-in and registration cannot complete.",
        error: "connection timeout",
        hint: "Check DATABASE_URL on the deployment (percent-encode special characters in the password).",
      })
    );
    expect(failure.kind).toBe(FAILURE_KIND.SERVER);
    expect(failure.title).toBe("Wasta's server hit a problem");
    expect(failure.description).toMatch(/Nothing is wrong with your account/);
    expect(failure.description).not.toMatch(/DATABASE_URL/);
    // The operator's words are kept — for the disclosure, not the headline.
    expect(failure.technical).toMatch(/connection timeout/);
    expect(failure.technical).toMatch(/DATABASE_URL/);
  });

  it("names a schema fault as a deployment fault", () => {
    const failure = describeAuthFailure(
      answered(503, {
        code: "schema_out_of_date",
        detail: "The database is missing a column this version needs (column vendors.country does not exist).",
        hint: "Run `alembic upgrade head` against this database.",
      })
    );
    expect(failure.kind).toBe(FAILURE_KIND.SCHEMA);
    expect(failure.title).toMatch(/schema/i);
    expect(failure.description).toMatch(/deployment fault/);
    expect(failure.description).not.toMatch(/alembic/);
  });

  it("tells a server that did not answer apart from a phone that is not connected", () => {
    const slow = describeAuthFailure(timeoutError());
    expect(slow.kind).toBe(FAILURE_KIND.TIMEOUT);
    expect(slow.title).toBe("The server didn't answer in time");
    expect(slow.description).toMatch(/Nothing is wrong with your account/);

    const offline = describeAuthFailure({ message: "Network Error" });
    expect(offline.kind).toBe(FAILURE_KIND.OFFLINE);
    expect(offline.title).toBe("You're not connected");
  });

  it("speaks of sign-up when the sign-up is what failed", () => {
    expect(describeAuthFailure(answered(409, { detail: "That handle is taken" }), "register").title).toBe(
      "Couldn't create the account"
    );
    expect(describeAuthFailure(answered(500, {}), "register").description).toMatch(/sign-up/);
  });
});

describe("the sign-in form", () => {
  it("keeps a refused sign-in on the form instead of flashing a toast", async () => {
    mocks.login.mockRejectedValue(answered(401, { detail: "Invalid credentials" }));
    renderForm();
    submitSignIn();

    const panel = await screen.findByTestId("auth-failure");
    expect(panel).toHaveAttribute("role", "alert");
    expect(panel).toHaveTextContent("Couldn't sign in");
    expect(panel).toHaveTextContent("Invalid credentials");
    expect(mocks.toast.error).not.toHaveBeenCalled();
    // A wrong password is not a sleeping server: it is asked once.
    expect(mocks.login).toHaveBeenCalledTimes(1);
  });

  it("shows a server fault as a server fault, with the operator's words folded away", async () => {
    mocks.login.mockRejectedValue(
      answered(503, {
        detail: "The database is unavailable. Sign-in and registration cannot complete.",
        error: "connection timeout",
        hint: "Check DATABASE_URL on the deployment.",
      })
    );
    renderForm();
    submitSignIn();

    const panel = await screen.findByTestId("auth-failure");
    expect(panel).toHaveTextContent("Wasta's server hit a problem");
    const said = within(panel).getByText(/Nothing is wrong with your account/);
    expect(said.textContent).not.toMatch(/DATABASE_URL/);

    // The operator's words are there, but folded away until asked for.
    const disclosure = within(panel).getByText("What the server said").closest("details");
    expect(disclosure).not.toHaveAttribute("open");
    fireEvent.click(within(panel).getByText("What the server said"));
    expect(disclosure).toHaveAttribute("open");
    expect(disclosure).toHaveTextContent("DATABASE_URL");
  });

  it("asks again when the first attempt times out, and says the server is starting up", async () => {
    let release;
    mocks.login
      .mockRejectedValueOnce(timeoutError())
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve({ data: { access_token: "t", refresh_token: "r" } });
          })
      );
    mocks.me.mockResolvedValue({ data: ME });
    renderForm();
    submitSignIn();

    expect(await screen.findByText(COLD_START_LABEL)).toBeInTheDocument();
    expect(mocks.login.mock.calls.map((call) => call[2])).toEqual([
      { timeout: FIRST_ATTEMPT_MS },
      { timeout: SECOND_ATTEMPT_MS },
    ]);

    release();
    await waitFor(() => expect(screen.queryByTestId("auth-failure")).toBeNull());
    expect(mocks.toast.success).toHaveBeenCalledWith("Welcome back");
  });

  it("gives up after the second timeout, and says why", async () => {
    mocks.login.mockRejectedValue(timeoutError());
    renderForm();
    submitSignIn();

    const panel = await screen.findByTestId("auth-failure");
    expect(panel).toHaveTextContent("The server didn't answer in time");
    expect(panel).toHaveTextContent("Nothing is wrong with your account");
    expect(mocks.login).toHaveBeenCalledTimes(2);
  });

  it("clears the reason when the next attempt starts", async () => {
    mocks.login
      .mockRejectedValueOnce(answered(401, { detail: "Invalid credentials" }))
      .mockResolvedValueOnce({ data: { access_token: "t" } });
    mocks.me.mockResolvedValue({ data: ME });
    renderForm();
    submitSignIn();
    await screen.findByTestId("auth-failure");

    submitSignIn();
    await waitFor(() => expect(screen.queryByTestId("auth-failure")).toBeNull());
    expect(mocks.login).toHaveBeenCalledTimes(2);
  });
});

describe("the session check", () => {
  it("asks twice when the first attempt times out, and is slow only while it does", async () => {
    const slowDuringRetry = [];
    mocks.me
      .mockImplementationOnce(() => Promise.reject(timeoutError()))
      .mockImplementationOnce(() => {
        slowDuringRetry.push(useAuthStore.getState().slow);
        return Promise.resolve({ data: ME });
      });
    useAuthStore.setState({ token: "t" });

    await useAuthStore.getState().fetchVendor();

    expect(mocks.me.mock.calls.map(([config]) => config)).toEqual([
      { timeout: FIRST_ATTEMPT_MS },
      { timeout: SECOND_ATTEMPT_MS },
    ]);
    expect(slowDuringRetry).toEqual([true]);
    expect(useAuthStore.getState().vendor).toEqual(ME);
    expect(useAuthStore.getState().slow).toBe(false);
    expect(useAuthStore.getState().authFailure).toBeNull();
  });

  it("classifies a failure a whole screen can show", async () => {
    mocks.me.mockRejectedValue(
      answered(503, {
        detail: "The database is unavailable.",
        error: "connection timeout",
        hint: "Check DATABASE_URL.",
      })
    );
    useAuthStore.setState({ token: "t" });

    await useAuthStore.getState().fetchVendor();

    const state = useAuthStore.getState();
    expect(state.ready).toBe(true);
    expect(state.slow).toBe(false);
    expect(state.authFailure.kind).toBe(FAILURE_KIND.SERVER);
    expect(state.authFailure.title).toBe("The server hit a problem");
    expect(state.authFailure.technical).toMatch(/DATABASE_URL/);
    expect(state.authError).toMatch(/profile didn't load/);
  });

  it("does not ask again after the server has answered", async () => {
    mocks.me.mockRejectedValue(answered(500, {}));
    useAuthStore.setState({ token: "t" });

    await useAuthStore.getState().fetchVendor();

    expect(mocks.me).toHaveBeenCalledTimes(1);
  });

  it("signs nobody out over a server fault", async () => {
    mocks.me.mockRejectedValue(answered(503, {}));
    useAuthStore.setState({ token: "t", refreshToken: "r" });

    await useAuthStore.getState().fetchVendor();

    expect(useAuthStore.getState().token).toBe("t");
    expect(useAuthStore.getState().refreshToken).toBe("r");
  });
});
