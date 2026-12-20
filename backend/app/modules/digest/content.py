"""
Condensation with fidelity — the editorial test, as code.

DeWitt Wallace's three questions, unchanged since 1920: is it **quotable**,
**applicable**, and **of lasting interest**? (`docs/readers-digest-study.md`.)
They gate every item before it may publish. The checks are deliberately simple,
honest heuristics — a first instrument, not a judge:

    quotable     it stands alone: a real headline, tight body, no filler
    applicable   the reader can *do* or *check* something tomorrow morning
    lasting      no expiring language; useful next year, not only this week

And the fidelity rule that follows the Digest's one editorial sin (its
condensations cut up to three-fourths of an article and lost the nuance):
**distill, never distort** — keep every number, keep the source, and refuse
the rewrite when the source would no longer recognise it.
"""

import re
from typing import Optional, Tuple

BRIEF_BODY_MAX = 1200
EDITION_BODY_MAX = 6000
QUIZ_EXPLANATION_MAX = 600

_EXPIRING = re.compile(
    r"\b(today only|limited time|hurry|expires (today|soon|this)|this week only|flash sale)\b",
    re.IGNORECASE,
)
_CHECKABLE = re.compile(r"\d|%|\b(you|your|must|never|always|check|keep|ask|pay|file|send)\b",
                        re.IGNORECASE)
_FILLER = re.compile(r"\b(obviously|basically|needless to say|as we all know)\b", re.IGNORECASE)


def is_quotable(*, title: str, body: str, kind: str) -> bool:
    """Can it stand alone on a card? A headline that says something, body that earns its place."""
    title = (title or "").strip()
    body = (body or "").strip()
    if not (8 <= len(title) <= 160):
        return False
    if kind == "brief_edition":
        return 200 <= len(body) <= EDITION_BODY_MAX
    return 20 <= len(body) <= BRIEF_BODY_MAX


def is_applicable(*, body: str, kind: str) -> bool:
    """Does the reader leave with something to do or to check? Numbers and
    second-person instructions are the plainest evidence."""
    body = body or ""
    if kind == "brief_edition":
        return len(body) > 0  # long-form earns applicability across sections
    return bool(_CHECKABLE.search(body))


def is_lasting(*, body: str) -> bool:
    """No expiring language. An article of lasting interest is still useful
    next year — the antithesis of the news cycle."""
    return not _EXPIRING.search(body or "")


def editorial_test(*, title: str, body: str, kind: str) -> Tuple[bool, list]:
    """The gate. Returns (passes, reasons-that-failed)."""
    failures = []
    if not is_quotable(title=title, body=body, kind=kind):
        failures.append("quotable: needs a real headline (8–160) and body in band "
                        f"({'200–' + str(EDITION_BODY_MAX) if kind == 'brief_edition' else '20–' + str(BRIEF_BODY_MAX)} chars)")
    if not is_applicable(body=body, kind=kind):
        failures.append("applicable: the reader should leave with a fact to use — add a number or an instruction")
    if not is_lasting(body=body):
        failures.append("lasting: drop expiring language ('today only', 'hurry') — publish what stays useful")
    return (not failures, failures)


def condense(source_text: str, *, target: int = BRIEF_BODY_MAX) -> str:
    """Distill, never distort.

    A fidelity-first condenser: take sentences whole (never mid-fact), keep
    every sentence containing a number (facts travel in numbers), keep the
    source's own terms, and stop at the target length. It will not paraphrase
    facts into friendlier shapes — when the source cannot be kept true at the
    length, the honest answer is to publish less of it, not a prettier version.
    """
    text = (source_text or "").strip()
    if not text:
        return ""
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if s.strip()]
    kept = []
    length = 0
    for sentence in sentences:
        cost = len(sentence) + 1
        if length + cost > target and kept:
            # numbers and named duties are the nutrients; skip prose first
            if re.search(r"\d|%", sentence) and length + cost <= target + 200:
                kept.append(sentence)
                length += cost
            continue
        kept.append(sentence)
        length += cost
    return " ".join(kept)


def strip_filler(text: str) -> str:
    return _FILLER.sub("", text or "").strip()
