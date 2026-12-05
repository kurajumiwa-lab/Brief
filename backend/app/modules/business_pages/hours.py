"""Opening hours: one shape, and one answer to "are they open now?".

A page stores `hours` as a list of days, each with windows written as
"HH:MM-HH:MM" in East Africa Time (UTC+3, no daylight saving). The backfill in
`0092_business_pages` wrote the same windows with an en dash and three-letter
day names, so both are read; everything written from now on is normalised.

A window whose end is not after its start is an overnight window: "18:00-02:00"
is open from six in the evening until two the next morning. "00:00-24:00" is
the whole day.
"""

import re
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import HTTPException

#: East Africa Time. Kenya, Uganda, Tanzania, Rwanda and Ethiopia share it and
#: none of them observes daylight saving, so a fixed offset is exact.
EAT = timezone(timedelta(hours=3))

WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
_DAY_LOOKUP = {name.lower(): name for name in WEEKDAYS}
_DAY_LOOKUP.update({name[:3].lower(): name for name in WEEKDAYS})

_WINDOW = re.compile(r"^\s*(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})\s*$")
MAX_WINDOWS_PER_DAY = 3


def _minutes(hour: int, minute: int) -> Optional[int]:
    if hour == 24 and minute == 0:
        return 24 * 60
    if hour > 23 or minute > 59:
        return None
    return hour * 60 + minute


def parse_window(text: str) -> Optional[tuple]:
    """("08:00-17:00") → (480, 1020). None when it is not a window."""
    match = _WINDOW.match(str(text or ""))
    if not match:
        return None
    start = _minutes(int(match.group(1)), int(match.group(2)))
    end = _minutes(int(match.group(3)), int(match.group(4)))
    if start is None or end is None or start == end:
        return None
    return start, end


def _day_name(value) -> Optional[str]:
    return _DAY_LOOKUP.get(str(value or "").strip().lower())


def normalise_hours(raw) -> list:
    """What an owner sent into what is stored.

    Days are ordered Monday first, windows are written "HH:MM-HH:MM", a day
    with no window is left out (it says nothing), and a window that cannot be
    read is refused rather than dropped — a silently lost opening time is a
    shop that looks closed.
    """
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise HTTPException(422, "Hours must be a list of days")
    by_day: dict = {}
    for entry in raw:
        if not isinstance(entry, dict):
            raise HTTPException(422, "Each day of hours needs a day and its windows")
        day = _day_name(entry.get("day"))
        if day is None:
            raise HTTPException(422, "Hours can only be set for Monday to Sunday")
        windows = entry.get("windows") or []
        if isinstance(windows, str):
            windows = [windows]
        if not isinstance(windows, list):
            raise HTTPException(422, "A day's hours must be a list of windows")
        cleaned = []
        for window in windows:
            text = str(window or "").strip()
            if not text:
                continue
            if parse_window(text) is None:
                raise HTTPException(422, "Write opening hours as 08:00-17:00")
            start, end = parse_window(text)
            cleaned.append(f"{start // 60:02d}:{start % 60:02d}-{end // 60:02d}:{end % 60:02d}")
        if len(cleaned) > MAX_WINDOWS_PER_DAY:
            raise HTTPException(422, f"Up to {MAX_WINDOWS_PER_DAY} windows a day")
        if cleaned:
            by_day[day] = cleaned
    return [{"day": day, "windows": by_day[day]} for day in WEEKDAYS if day in by_day]


def open_now(hours, now: Optional[datetime] = None) -> Optional[bool]:
    """True, False, or None when the page publishes no readable hours.

    None is an answer, not a failure: a page that has not said when it opens
    is not "closed", it is unknown, and a badge must not guess.
    """
    if not hours:
        return None
    moment = now or datetime.now(EAT)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=EAT)
    moment = moment.astimezone(EAT)
    minute = moment.hour * 60 + moment.minute
    today = WEEKDAYS[moment.weekday()]
    yesterday = WEEKDAYS[(moment.weekday() - 1) % 7]

    by_day = {}
    for entry in hours:
        if isinstance(entry, dict):
            day = _day_name(entry.get("day"))
            if day is not None:
                by_day.setdefault(day, []).extend(entry.get("windows") or [])
    if not any(by_day.values()):
        # Days with no windows at all are not a schedule; they are an empty form.
        return None

    for day, windows in ((today, by_day.get(today, [])), (yesterday, by_day.get(yesterday, []))):
        for window in windows:
            parsed = parse_window(window)
            if parsed is None:
                # Something is published for the relevant days but it cannot be
                # read, so neither "open" nor "closed" would be true.
                return None
            start, end = parsed
            if day == today:
                if start < end:
                    if start <= minute < end:
                        return True
                elif minute >= start:
                    return True  # the first half of an overnight window
            elif start > end and minute < end:
                return True  # the tail of yesterday's overnight window
    return False
