/**
 * A SLEEPING SERVER, GIVEN ONE SECOND CHANCE.
 *
 * A server that has not been asked anything for a while is stopped. The first
 * request after that has to load the whole application — and, on a fresh
 * deploy, bring the database up to date — before it can answer. That can take
 * longer than a request is normally given, and the request that pays for it is
 * the one that decides whether the person gets in at all: the session check,
 * or the sign-in itself.
 *
 * So those two requests are asked twice. The first attempt gets a short
 * clock. If it runs out, the screen says the server is starting up and asks
 * again with the full clock — by then the server is awake and answers quickly.
 *
 * A request that *did* get an answer is never repeated: a wrong password is
 * still a wrong password, a locked account is still locked, and a sign-up is
 * not run twice.
 */

/** The first attempt's clock: long enough for a warm server, short enough not to wait in silence. */
export const FIRST_ATTEMPT_MS = 15000;

/** The second attempt's clock. */
export const SECOND_ATTEMPT_MS = 30000;

/**
 * What the person is told while the second attempt is in flight. One sentence,
 * shared by the opening screen and the sign-in form, and true whether the
 * server is waking up or the link is simply slow: it is taking longer than
 * usual, and it is being asked again.
 */
export const COLD_START_LABEL = "The server is taking longer than usual — trying again…";

/**
 * Did the server accept the request and then not answer in time?
 *
 * Only a timeout earns a second attempt. A refusal (the device is offline, the
 * name does not resolve) is answered by the browser in moments, and asking
 * again would only make the wait longer.
 */
export function isTimeout(err) {
  return Boolean(err && (err.isTimeout === true || err.code === "ECONNABORTED"));
}

/**
 * @param {(timeout: number) => Promise<any>} attempt  the request, told how long it may wait
 * @param {{ onRetry?: () => void }} [options]  `onRetry` runs once, before the second attempt
 * @returns {Promise<any>} what the attempt resolved with
 */
export async function withColdStartRetry(attempt, { onRetry } = {}) {
  try {
    return await attempt(FIRST_ATTEMPT_MS);
  } catch (err) {
    if (!isTimeout(err)) throw err;
    if (typeof onRetry === "function") onRetry();
    return attempt(SECOND_ATTEMPT_MS);
  }
}
