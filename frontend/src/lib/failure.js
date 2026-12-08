/**
 * WHY A REQUEST FAILED — one classification, every screen.
 *
 * A shop front that failed to load used to print the API's own sentence as its
 * headline:
 *
 *     The database is reachable but its tables do not exist yet.
 *
 * That string is a *diagnostic for whoever runs the deployment*. On a customer's
 * phone it is alarming, it says nothing about the vendor they were looking for,
 * and — worse — it was printed above "No vendor answers to @ogallo", which was
 * untrue: the vendor existed, their shelf rendered one tab away, and the only
 * thing actually broken was a migration nobody had run.
 *
 * So: classify first, then write. Every failure has a `kind`, a headline a person
 * can read, a description that says what it means *for them*, and the server's
 * original text kept separately in `technical` where it can be disclosed but
 * never used as a title.
 *
 * `retryable` is a promise, not a mood: a retry is offered only when repeating
 * the request could plausibly work. A 404 will not become a 200 by asking again.
 */

export const FAILURE_KIND = {
  OFFLINE: "offline",
  TIMEOUT: "timeout",
  AUTH: "auth",
  FORBIDDEN: "forbidden",
  NOT_FOUND: "not_found",
  RATE_LIMITED: "rate_limited",
  INVALID: "invalid",
  SCHEMA: "schema",
  SERVER: "server",
  UNKNOWN: "unknown",
};

/** The backend's own words about a failure. Logs and support, never a headline. */
export function apiDetail(err) {
  const data = err?.response?.data;
  const detail = data?.detail;
  if (typeof detail === "string" && detail.trim()) return detail.trim();
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0];
    const where = Array.isArray(first?.loc) ? first.loc.slice(-1)[0] : null;
    return where ? `${where}: ${first.msg}` : first.msg || null;
  }
  if (typeof data === "string" && data.trim()) return data.slice(0, 300);
  return null;
}

/**
 * Is this a deployment whose database schema is behind its code?
 *
 * The backend tags that class of failure `code: "schema_out_of_date"` because the
 * exception type alone cannot tell a missing table from a missing column. When
 * the tag is absent (an older API, a proxy error page) the status still carries
 * the signal: a 503 whose text mentions the schema.
 */
function isSchemaFailure(status, data) {
  if (status !== 503) return false;
  if (data?.code === "schema_out_of_date") return true;
  const text = `${data?.detail || ""} ${data?.hint || ""} ${data?.error || ""}`;
  return /schema|tables? do(es)? not exist|does not exist|relation|column/i.test(text);
}

const STATUS_TITLE = {
  400: "That request was rejected",
  401: "Your session ended",
  403: "This account isn't allowed to see that",
  404: "Nothing lives at this address",
  409: "That conflicts with something already recorded",
  413: "That file is too large to send",
  422: "Some of those details need fixing",
  429: "That's a lot of requests at once",
};

/**
 * @param {any}    err      an axios error (or anything thrown)
 * @param {object} context  { subject } — what was being loaded, as a noun phrase
 *                          ("@ogallo", "your shelf", "the network feed")
 * @returns {{kind,status,title,description,technical,retryable}}
 */
export function describeFailure(err, { subject = "that page" } = {}) {
  // A failure that explains itself — the photo upload path composes a sentence
  // naming the actual cause (a HEIC file, a size limit, a refusal). Keep the
  // *kind* from whatever it wraps, so retry-ability and the status still come
  // from the transport, but show its words rather than "You're not connected"
  // for what may well have been a 500 from a reachable server.
  if (err?.expose && err.cause && err.cause !== err && typeof err.message === "string") {
    return { ...describeFailure(err.cause, { subject }), description: err.message, technical: err.message };
  }

  const status = err?.response?.status || 0;
  const data = err?.response?.data;
  // The server's own words, kept whole: what it said, the error behind it and
  // the hint it left for whoever runs the deployment. A fault report needs all
  // three; a headline needs none of them.
  const technical = serverWords(data) || apiDetail(err) || err?.message || null;

  // ── no response at all ────────────────────────────────────────────────
  if (!status) {
    if (err?.isTimeout || err?.code === "ECONNABORTED") {
      return {
        kind: FAILURE_KIND.TIMEOUT,
        status: 0,
        title: "The server didn't answer in time",
        description:
          "It may have been starting up. Nothing was changed — try again in a moment.",
        technical,
        retryable: true,
      };
    }
    return {
      kind: FAILURE_KIND.OFFLINE,
      status: 0,
      title: "You're not connected",
      description: `Wasta couldn't reach the network to load ${subject}. Your saved data is untouched; try again when you're back online.`,
      technical,
      retryable: true,
    };
  }

  // ── reachable, but broken server-side ─────────────────────────────────
  if (isSchemaFailure(status, data)) {
    return {
      kind: FAILURE_KIND.SCHEMA,
      status,
      title: "The server's database is missing part of its schema",
      description:
        "This is a deployment fault, not a problem with what you asked for. The operator needs to run the database migrations; then retry and this will load.",
      technical,
      retryable: true,
    };
  }

  if (status >= 500) {
    return {
      kind: FAILURE_KIND.SERVER,
      status,
      title: "The server hit a problem",
      description: `Wasta answered, but couldn't build ${subject} (${status}). Nothing was changed — retrying is safe.`,
      technical,
      retryable: true,
    };
  }

  // ── the request itself ────────────────────────────────────────────────
  if (status === 401) {
    return {
      kind: FAILURE_KIND.AUTH,
      status,
      title: STATUS_TITLE[401],
      description: "You were signed out, or the session expired. Sign in again — your account and records are untouched.",
      technical,
      retryable: false,
    };
  }
  if (status === 403) {
    return {
      kind: FAILURE_KIND.FORBIDDEN,
      status,
      title: STATUS_TITLE[403],
      description: `You're signed in, but this account doesn't have access to ${subject}.`,
      technical,
      retryable: false,
    };
  }
  if (status === 404) {
    return {
      kind: FAILURE_KIND.NOT_FOUND,
      status,
      title: STATUS_TITLE[404],
      description: `${capitalise(subject)} ${subject === "that page" ? "may have moved or never existed" : "wasn't found"}. The handle may have changed, or the business may have left the network.`,
      technical,
      retryable: false,
    };
  }
  if (status === 429) {
    return {
      kind: FAILURE_KIND.RATE_LIMITED,
      status,
      title: STATUS_TITLE[429],
      description: "Wasta is pacing requests to keep the network up for everyone. Give it a moment, then retry.",
      technical,
      retryable: true,
    };
  }
  if (status === 400 || status === 422) {
    return {
      kind: FAILURE_KIND.INVALID,
      status,
      title: STATUS_TITLE[status] || "That request was rejected",
      description: technical || "The server didn't accept those values.",
      technical,
      retryable: false,
    };
  }

  return {
    kind: FAILURE_KIND.UNKNOWN,
    status,
    title: `Wasta answered ${status}`,
    description: `Couldn't load ${subject}. Nothing was changed — retrying is safe.`,
    technical,
    retryable: true,
  };
}

/**
 * The server's own words about a 5xx, in one line: what it said, the error
 * behind it, and the hint it left for whoever runs the deployment. That is what
 * a fault report needs and a customer does not, so it sits behind a disclosure
 * rather than in a headline.
 */
function serverWords(data) {
  const parts = [data?.detail, data?.error, data?.hint].filter(
    (part) => typeof part === "string" && part.trim()
  );
  return parts.length ? parts.join(" — ") : null;
}

/**
 * WHY SIGNING IN FAILED — in words that do not blame the person trying.
 *
 * `describeFailure` is written for a screen that failed to load, and its 401
 * ("Your session ended") is the wrong sentence for a sign-in that was refused:
 * nobody was signed in to begin with. So the sign-in form has its own, on the
 * same rule — a 5xx is never described in the server's words — with one
 * promise added: a fault on the server's side never reads as a problem with
 * the account.
 *
 * @param {any} err  an axios error (or anything thrown)
 * @param {"login"|"register"} mode
 * @returns {{kind,status,title,description,technical,retryable}}
 */
export function describeAuthFailure(err, mode = "login") {
  const status = err?.response?.status || 0;
  const data = err?.response?.data;
  const refused = mode === "register" ? "Couldn't create the account" : "Couldn't sign in";
  const attempt = mode === "register" ? "sign-up" : "sign-in";

  // The server explaining a rule to the person holding the phone: a wrong
  // password, a locked account, a field that needs fixing. Those are its own
  // words to keep.
  if (status >= 400 && status < 500) {
    const kind =
      status === 401 ? FAILURE_KIND.AUTH
      : status === 403 ? FAILURE_KIND.FORBIDDEN
      : status === 429 ? FAILURE_KIND.RATE_LIMITED
      : FAILURE_KIND.INVALID;
    return {
      kind,
      status,
      title: refused,
      description: apiDetail(err) || "The server rejected those details.",
      technical: null,
      // Asking again cannot fix a wrong password. A lockout lifts by itself.
      retryable: status === 429,
    };
  }

  // ── no response at all ────────────────────────────────────────────────
  if (!status) {
    if (err?.isTimeout || err?.code === "ECONNABORTED") {
      return {
        kind: FAILURE_KIND.TIMEOUT,
        status: 0,
        title: "The server didn't answer in time",
        description:
          "It may be starting up. Nothing is wrong with your account — try again in a moment.",
        technical: err?.message || null,
        retryable: true,
      };
    }
    return {
      kind: FAILURE_KIND.OFFLINE,
      status: 0,
      title: "You're not connected",
      description:
        "Wasta couldn't reach the network. Check your connection and try again — nothing is wrong with your account.",
      technical: err?.message || null,
      retryable: true,
    };
  }

  // ── reachable, but broken server-side ─────────────────────────────────
  if (isSchemaFailure(status, data)) {
    return {
      kind: FAILURE_KIND.SCHEMA,
      status,
      title: "The server's database is missing part of its schema",
      description:
        "This is a deployment fault, not a problem with your account. Whoever runs the site needs to apply the database migrations; then this will work.",
      technical: serverWords(data) || apiDetail(err),
      retryable: true,
    };
  }

  return {
    kind: FAILURE_KIND.SERVER,
    status,
    title: "Wasta's server hit a problem",
    description: `The server answered ${status} and could not complete the ${attempt}. Nothing is wrong with your account, and nothing was changed — try again in a moment.`,
    technical: serverWords(data) || apiDetail(err) || err?.message || null,
    retryable: true,
  };
}

function capitalise(text = "") {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A single sentence for a toast or an inline caption. Never the server's prose
 * when the server is the thing that broke.
 */
export function failureSentence(err, fallback = "Something went wrong") {
  const problem = describeFailure(err);
  if (problem.kind === FAILURE_KIND.INVALID) return problem.description;
  if (problem.kind === FAILURE_KIND.UNKNOWN && problem.status < 500) return fallback;
  return problem.title;
}
