import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ChatGPTConsent, Connections, Insights } from "@/pages/creators/Connections";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api, apiError: (_e, message) => message }));
vi.mock("@/stores/authStore", () => ({ useAuthStore: (pick) => pick({ vendor: { vendor_handle: "host" } }) }));
const mount = (el, path = "/creator-hub") => render(<MemoryRouter initialEntries={[path]}>{el}</MemoryRouter>);

beforeEach(() => vi.resetAllMocks());
describe("creator connections", () => {
  it("does not offer linking on an unconfigured deployment or imply verified metrics", async () => {
    api.get.mockResolvedValue({ data: { enabled: false } });
    mount(<Connections />);
    expect(await screen.findByText(/linking is unavailable/i)).toBeVisible();
    expect(screen.queryByRole("button", { name: /connect tiktok/i })).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });
  it("renders a source and retrieval date separately from ownership", () => {
    mount(<Insights insights={[{ metric: "follower_count", value: 451, source: "TikTok Display API", retrieved_at: "2026-11-27T23:00:00Z" }]} />);
    expect(screen.getByText(/TikTok Display API · retrieved 2026-11-27/)).toBeVisible();
    expect(screen.queryByText(/verified reach/i)).toBeNull();
  });
  it("requires a member decision and never substitutes an account ID or redirect", async () => {
    api.post.mockRejectedValue(new Error("expired request"));
    mount(<ChatGPTConsent />, "/connections/chatgpt?scope=creator_market.read&state=qa");
    expect(screen.getByText("@host")).toBeVisible();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/chatgpt/consent", { scope: "creator_market.read", state: "qa", allow: false }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid or unavailable connection request");
  });
});
