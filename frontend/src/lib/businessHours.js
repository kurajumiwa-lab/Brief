/**
 * OPENING HOURS — one shape in the editor, one answer to "are they open?".
 *
 * A page stores `hours` as a list of days, each with windows written as
 * "HH:MM-HH:MM" in East Africa Time (UTC+3, no daylight saving). Older rows
 * use an en dash and three-letter day names, so both are read.
 *
 * `isOpenNow` mirrors `backend/app/modules/business_pages/hours.py` exactly,
 * including the three answers: open, closed, and unknown. Unknown is not a
 * failure — a page that has not said when it opens is not "closed".
 */

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const MAX_WINDOWS_PER_DAY = 3;

const DAY_LOOKUP = new Map(WEEKDAYS.map((day) => [day.toLowerCase(), day]));
WEEKDAYS.forEach((day) => DAY_LOOKUP.set(day.slice(0, 3).toLowerCase(), day));

const WINDOW = /^\s*(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})\s*$/;

function minutesOf(hour, minute) {
  if (hour === 24 && minute === 0) return 24 * 60;
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

/** "08:00-17:00" → [480, 1020]. null when it is not a window. */
export function parseWindow(text) {
  const match = WINDOW.exec(String(text || ""));
  if (!match) return null;
  const start = minutesOf(Number(match[1]), Number(match[2]));
  const end = minutesOf(Number(match[3]), Number(match[4]));
  if (start === null || end === null || start === end) return null;
  return [start, end];
}

const pad = (value) => String(value).padStart(2, "0");
const hhmm = (total) => `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;

/** A week the editor can draw: every day, open or closed. */
export function emptyWeek() {
  return WEEKDAYS.map((day) => ({ day, open: false, windows: [] }));
}

/** What a page stored → what the editor draws. A window nobody can read is kept as text. */
export function weekFromHours(hours) {
  const byDay = new Map();
  (Array.isArray(hours) ? hours : []).forEach((entry) => {
    const day = DAY_LOOKUP.get(String(entry?.day || "").trim().toLowerCase());
    if (!day) return;
    const windows = Array.isArray(entry?.windows) ? entry.windows : [entry?.windows].filter(Boolean);
    byDay.set(day, [...(byDay.get(day) || []), ...windows]);
  });
  return WEEKDAYS.map((day) => {
    const windows = (byDay.get(day) || []).map((text) => {
      const parsed = parseWindow(text);
      if (!parsed) return { start: "", end: "", raw: String(text) };
      return { start: hhmm(parsed[0]), end: hhmm(parsed[1]) };
    });
    return { day, open: windows.length > 0, windows };
  });
}

/** What the editor holds → what the page stores. A day with no window is left out. */
export function hoursToPayload(week) {
  return (Array.isArray(week) ? week : [])
    .filter((entry) => entry?.open)
    .map((entry) => ({
      day: entry.day,
      windows: (entry.windows || [])
        .filter((window) => window?.start && window?.end)
        .map((window) => `${window.start}-${window.end}`),
    }))
    .filter((entry) => entry.windows.length > 0);
}

/** East Africa Time weekday and minute-of-day for a moment. */
function eatParts(now) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi", weekday: "long", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(now);
  const read = (type) => parts.find((part) => part.type === type)?.value;
  const hour = Number(read("hour")) % 24;
  return { day: read("weekday"), minute: hour * 60 + Number(read("minute")) };
}

/** true (open), false (closed) or null (the page has not said). */
export function isOpenNow(hours, now = new Date()) {
  if (!Array.isArray(hours) || hours.length === 0) return null;
  const byDay = new Map();
  hours.forEach((entry) => {
    const day = DAY_LOOKUP.get(String(entry?.day || "").trim().toLowerCase());
    if (!day) return;
    const windows = Array.isArray(entry?.windows) ? entry.windows : [entry?.windows].filter(Boolean);
    byDay.set(day, [...(byDay.get(day) || []), ...windows]);
  });
  if (![...byDay.values()].some((windows) => windows.length > 0)) return null;

  const { day: today, minute } = eatParts(now);
  const yesterday = WEEKDAYS[(WEEKDAYS.indexOf(today) - 1 + WEEKDAYS.length) % WEEKDAYS.length];
  for (const [day, windows] of [[today, byDay.get(today) || []], [yesterday, byDay.get(yesterday) || []]]) {
    for (const text of windows) {
      const parsed = parseWindow(text);
      if (!parsed) return null; // something is published for these days, but it cannot be read
      const [start, end] = parsed;
      if (day === today) {
        if (start < end ? start <= minute && minute < end : minute >= start) return true;
      } else if (start > end && minute < end) {
        return true; // the tail of yesterday's overnight window
      }
    }
  }
  return false;
}

/** "08:00-17:00" as a person says it: "8:00 am – 5:00 pm". */
export function formatWindow(text) {
  const parsed = parseWindow(text);
  if (!parsed) return String(text || "");
  const say = (total) => {
    // Both ways midnight is written — "00:00" and "24:00" — are said the same way.
    if (total === 0 || total === 24 * 60) return "midnight";
    const hour = Math.floor(total / 60) % 24;
    const suffix = hour < 12 ? "am" : "pm";
    const twelve = hour % 12 === 0 ? 12 : hour % 12;
    return `${twelve}:${pad(total % 60)} ${suffix}`;
  };
  return `${say(parsed[0])} – ${say(parsed[1])}`;
}
