import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import YouView from "@/components/you/YouView";
import AuthPage from "@/pages/auth/AuthPage";
import StartPage from "@/pages/start/StartPage";
import { useIdentityStore } from "@/stores/identityStore";
import { useAuthStore } from "@/stores/authStore";

const original = useAuthStore.getState();
const originalIdentity = useIdentityStore.getState();
afterEach(() => {
  useAuthStore.setState(original, true);
  useIdentityStore.setState(originalIdentity, true);
});

function Destination() {
  const { pathname, search, hash } = useLocation();
  return <output>{pathname}{search}{hash}</output>;
}

it("lists the three member tools on Profile without a shop or a provider grant", () => {
  render(<MemoryRouter><YouView /></MemoryRouter>);
  const tools = within(screen.getByRole("navigation", { name: "Sales and creator tools" }));
  for (const [label, href] of [[/GrabHub/, "/grabhub"], [/Creator Hub/, "/creator-hub"], [/Brand Campaigns/, "/campaigns"]]) {
    expect(tools.getByRole("link", { name: label })).toHaveAttribute("href", href);
  }
});

it.each([
  ["/grabhub?tab=publish", "GrabHub"],
  ["/campaigns#campaign-editor", "Brand Campaigns"],
])("preserves %s across Enter/Join and sign-in", async (from, label) => {
  render(<MemoryRouter initialEntries={[{ pathname: "/auth", state: { from } }]}>
    <Routes><Route path="/auth" element={<AuthPage />} /><Route path="*" element={<Destination />} /></Routes>
  </MemoryRouter>);
  expect(screen.getByText(`Continue to ${label}`)).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "Join" }));
  expect(screen.getByText(`Continue to ${label}`)).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "Enter" }));
  expect(screen.queryByText(/tab=publish/)).toBeNull();
  act(() => useAuthStore.setState({ token: "local-test-session" }));
  expect(await screen.findByText(from)).toBeVisible();
});


it("finishes Join before returning a new member to their original campaign", async () => {
  let finishProfile;
  useAuthStore.setState({
    register: () => {
      // Match the real store: set the token before fetching the vendor.
      useAuthStore.setState({ token: "new-test-session" });
      return new Promise((resolve) => { finishProfile = resolve; });
    },
  });
  useIdentityStore.setState({ load: vi.fn() });
  const from = "/campaigns?campaign=invited";
  render(<MemoryRouter initialEntries={[{ pathname: "/auth", state: { from } }]}>
    <Routes>
      <Route path="/auth" element={<AuthPage />} />
      <Route path="/start" element={<StartPage />} />
      <Route path="/campaigns" element={<Destination />} />
    </Routes>
  </MemoryRouter>);
  fireEvent.click(screen.getByRole("tab", { name: "Join" }));
  for (const [label, value] of [[/Your name/, "Test member"], [/^Email/, "member@example.test"], [/^Password/, "Test-only-123"]]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Create my free account" }));
  expect(screen.queryByText(from)).toBeNull();
  await act(async () => finishProfile());
  fireEvent.click(await screen.findByRole("button", { name: "Skip for now" }));
  expect(await screen.findByText(from)).toBeVisible();
});
