/**
 * A SLEEPING SERVER GETS ONE SECOND CHANCE — AND ONLY ONE.
 *
 * The first request a stopped serverless function receives can take longer
 * than the request was given. Two requests decide whether a person gets in —
 * the session check and the sign-in — so those two are asked again when the
 * first attempt times out. Nothing else is: a wrong password is still wrong,
 * and a sign-up that timed out may already have created the account.
 */
import { describe, it, expect, vi } from "vitest";

import {
  FIRST_ATTEMPT_MS,
  SECOND_ATTEMPT_MS,
  isTimeout,
  withColdStartRetry,
} from "@/lib/coldStart";

const timeoutError = () => ({ isTimeout: true, code: "ECONNABORTED", message: "timeout of 15000ms exceeded" });

describe("isTimeout", () => {
  it("recognises a request the server accepted and never answered", () => {
    expect(isTimeout(timeoutError())).toBe(true);
    expect(isTimeout({ code: "ECONNABORTED" })).toBe(true);
  });

  it("does not mistake a refusal, a server error or nothing at all for a timeout", () => {
    expect(isTimeout({ message: "Network Error" })).toBe(false);
    expect(isTimeout({ response: { status: 503 } })).toBe(false);
    expect(isTimeout({ response: { status: 401, data: { detail: "Invalid credentials" } } })).toBe(false);
    expect(isTimeout(null)).toBe(false);
    expect(isTimeout(undefined)).toBe(false);
  });
});

describe("withColdStartRetry", () => {
  it("gives the first attempt a short clock and the second the full one", async () => {
    const attempt = vi.fn().mockResolvedValue("ok");
    await expect(withColdStartRetry(attempt)).resolves.toBe("ok");
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(attempt).toHaveBeenCalledWith(FIRST_ATTEMPT_MS);
  });

  it("asks again after a timeout, and says so before it does", async () => {
    const onRetry = vi.fn();
    const attempt = vi
      .fn()
      .mockRejectedValueOnce(timeoutError())
      .mockResolvedValueOnce({ data: "second time" });

    await expect(withColdStartRetry(attempt, { onRetry })).resolves.toEqual({ data: "second time" });
    expect(attempt.mock.calls.map(([timeout]) => timeout)).toEqual([FIRST_ATTEMPT_MS, SECOND_ATTEMPT_MS]);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("gives up after the second timeout rather than asking a third time", async () => {
    const onRetry = vi.fn();
    const attempt = vi.fn().mockRejectedValue(timeoutError());

    await expect(withColdStartRetry(attempt, { onRetry })).rejects.toMatchObject({ code: "ECONNABORTED" });
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("never repeats a request that got an answer", async () => {
    const onRetry = vi.fn();
    const refused = { response: { status: 401, data: { detail: "Invalid credentials" } } };
    const attempt = vi.fn().mockRejectedValue(refused);

    await expect(withColdStartRetry(attempt, { onRetry })).rejects.toBe(refused);
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("survives being called without an onRetry", async () => {
    const attempt = vi.fn().mockRejectedValueOnce(timeoutError()).mockResolvedValueOnce("ok");
    await expect(withColdStartRetry(attempt)).resolves.toBe("ok");
  });
});
