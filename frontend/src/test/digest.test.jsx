import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/api", () => ({
  digestAPI: {
    today: vi.fn(),
    items: vi.fn(),
    item: vi.fn(),
    answer: vi.fn(),
    submit: vi.fn(),
    mySubmissions: vi.fn(),
  },
  bodyAPI: { pulse: vi.fn() },
}));

import { digestAPI } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import DailyBriefCard from "@/components/digest/DailyBriefCard";
import BusinessPowerCard from "@/components/digest/BusinessPowerCard";
import DigestEditions from "@/components/digest/DigestEditions";
import SubmitStoryCard from "@/components/digest/SubmitStoryCard";

const wrap = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ token: "tok", user: { id: "u1" } });
});

describe("DailyBriefCard", () => {
  it("says nothing at all when no brief is published", async () => {
    digestAPI.today.mockResolvedValue({ data: { brief: null, quiz: null } });
    const { container } = wrap(<DailyBriefCard />);
    await waitFor(() => expect(digestAPI.today).toHaveBeenCalled());
    expect(container.querySelector("[data-testid=daily-brief]")).toBeNull();
  });

  it("renders the brief with its source credited", async () => {
    digestAPI.today.mockResolvedValue({
      data: {
        brief: {
          id: "b1", kind: "brief", title: "Your KRA PIN is exactly 11 characters",
          body: "A letter, nine digits, and a capital letter. Check yours before the next invoice.",
          source_name: "KRA eTIMS", source_url: "https://www.kra.go.ke",
        },
        quiz: null,
      },
    });
    wrap(<DailyBriefCard />);
    expect(await screen.findByTestId("daily-brief")).toBeTruthy();
    expect(screen.getByText("A brief a day")).toBeTruthy();
    expect(screen.getByText("KRA eTIMS")).toBeTruthy();
  });
});

describe("BusinessPowerCard", () => {
  const quiz = {
    id: "q1", kind: "quiz", question: "How many characters is a KRA PIN?",
    title: "Business Power: how long is a KRA PIN?",
    options: ["9", "10", "11", "12"], source_name: "The Wasta desks",
    explanation: "11 characters in the shape A123456789B.",
  };

  it("records an answer and teaches with the explanation", async () => {
    digestAPI.today.mockResolvedValue({ data: { brief: null, quiz } });
    digestAPI.answer.mockResolvedValue({
      data: { correct: true, answer_index: 2, explanation: quiz.explanation, first_try: true },
    });
    wrap(<BusinessPowerCard />);
    fireEvent.click(await screen.findByText("11"));
    const feedback = await screen.findByTestId("power-feedback");
    expect(feedback.textContent).toContain("Correct.");
    expect(feedback.textContent).toContain("A123456789B");
    expect(digestAPI.answer).toHaveBeenCalledWith("q1", 2);
  });

  it("offers sign-in instead of a broken quiz when logged out", async () => {
    useAuthStore.setState({ token: null, user: null });
    digestAPI.today.mockResolvedValue({ data: { brief: null, quiz } });
    wrap(<BusinessPowerCard />);
    expect(await screen.findByText("Sign in")).toBeTruthy();
    expect(digestAPI.answer).not.toHaveBeenCalled();
  });
});

describe("DigestEditions", () => {
  it("lists Condensed reads and is silent without them", async () => {
    digestAPI.items.mockResolvedValue({
      data: { items: [{ id: "e1", title: "The eTIMS essentials, condensed", body: "…", source_name: "KRA eTIMS" }] },
    });
    wrap(<DigestEditions />);
    expect(await screen.findByTestId("digest-editions")).toBeTruthy();
    expect(screen.getByText("The eTIMS essentials, condensed")).toBeTruthy();
    // Wrapped in a horizontal snap carousel (2027-01-01): one card per
    // read on a sideways-scrolling track, the next card peeking.
    const card = screen.getByTestId("digest-card");
    expect(card).toHaveAttribute("href", "/digest/e1");
    expect(card.parentElement.className).toMatch(/snap-x/);
    expect(card.parentElement.className).toMatch(/overflow-x-auto/);

    digestAPI.items.mockResolvedValue({ data: { items: [] } });
    const { container } = wrap(<DigestEditions />);
    await waitFor(() => expect(digestAPI.items).toHaveBeenCalled());
    expect(container.querySelector("[data-testid=digest-editions]")).toBeNull();
  });
});

describe("SubmitStoryCard", () => {
  it("sends a story to the desk and states the real reward", async () => {
    digestAPI.submit.mockResolvedValue({
      data: { id: "s1", status: "received", desk: "enterprise", reward_points: 0 },
    });
    wrap(<SubmitStoryCard />);
    fireEvent.click(await screen.findByText("Submit your story"));
    fireEvent.change(screen.getByPlaceholderText("What happened, in one line"), {
      target: { value: "How the kitchen changed my week" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Tell it plainly/), {
      target: {
        value: "I brought one dish to the tasting and left with two standing orders from nearby offices.",
      },
    });
    fireEvent.click(screen.getByText("Send to the desk"));
    await screen.findByText("Received — the desk is reading.");
    expect(screen.getByText(/50 points/)).toBeTruthy();
    expect(digestAPI.submit).toHaveBeenCalled();
  });
});
