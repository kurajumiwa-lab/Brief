"""The guided templates. This catalogue is the product.

An edition is never a blank page. A person chooses what they are publishing —
a story, an event, a co-buy, a seller, a service, a group, a sponsored
placement — and that choice decides three things at once:

  · **what the edition is attached to** (`subject_kind`), so the facts come
    from the record that already exists rather than being typed again;
  · **the shape of the presentation** — which slides, in which order, and what
    each one is for;
  · **what the reader is asked to do** — the call to action on the last slide
    points at the attached record.

The catalogue lives on the server because it is the contract: the same list
validates a write, renders the composer's prompts and seeds the empty
discovery feed. A client cannot invent a template, and a template cannot be
attached to the wrong kind of subject.

Slide fields are *starting points*, not constraints. `heading` and `body` are
the placeholder text a person edits; `prompt` is the one line of guidance
shown above the field. `media` says which kind of file the slide is designed
to carry (None means the slide is words only).
"""

from __future__ import annotations

# What each subject kind is called in the discovery feed. The feed's category
# filter and the composer's doors both read this.
CATEGORIES: dict[str, str] = {
    "story": "Story",
    "event": "Event",
    "co_buy": "Co-buy",
    "seller": "Seller",
    "service": "Service",
    "group": "Group",
    "sponsored": "Sponsored",
}

# The order the doors appear in. Stories first: it is the one kind that needs
# nothing to exist before it can be published.
CATEGORY_ORDER = ("story", "event", "co_buy", "seller", "service", "group", "sponsored")

# What a person can attach an edition to, in the words the composer uses.
ATTACHMENT_LABELS: dict[str, str] = {
    "story": "Nothing — a story stands on its own",
    "event": "An event you organise",
    "co_buy": "A co-buy table you host",
    "seller": "Your seller page",
    "service": "A service you offer",
    "group": "A group you run",
    "sponsored": "Your destination link",
}


def _slide(kind, label, prompt, *, heading="", body="", bullets=None, cta_label="", media=None):
    return {
        "kind": kind,
        "label": label,
        "prompt": prompt,
        "heading": heading,
        "body": body,
        "bullets": list(bullets or []),
        "cta_label": cta_label,
        "media": media,
    }


TEMPLATES: tuple[dict, ...] = (
    {
        "key": "story",
        "name": "Tell a story",
        "subject_kind": "story",
        "summary": "A short read: a cover, a few scenes, and one thing to do next.",
        "best_for": "Lessons, launches, explainers, neighbourhood news",
        "slides": [
            _slide("cover", "Cover", "A title people will stop for."),
            _slide("story", "The scene", "Set the scene in two or three sentences.",
                   heading="What happened"),
            _slide("story", "The turn", "The part worth knowing.",
                   heading="What changed"),
            _slide("quote", "A line to remember", "One sentence worth repeating."),
            _slide("action", "What to do next", "The one thing a reader can do now.",
                   heading="Next step", cta_label="Open Wasta"),
        ],
    },
    {
        "key": "event",
        "name": "Promote an event",
        "subject_kind": "event",
        "summary": "Why this event, what is included, and where to book. The date, place and price are read from the event itself.",
        "best_for": "Trade shows, sourcing trips, popup markets, workshops",
        "slides": [
            _slide("cover", "Cover", "Name the event the way a guest would."),
            _slide("story", "Why this event", "What a guest gets out of coming.",
                   heading="Why come"),
            _slide("list", "What is included", "Up to six things, one line each.",
                   heading="What is included", bullets=["Transport", "Lunch", "Market walk"]),
            _slide("media", "A photograph or a voice note", "A picture from the last one, or thirty seconds in your own voice.",
                   heading="See it", media="image"),
            _slide("action", "Book a place", "The button opens the event page.",
                   heading="Save your place", cta_label="See the event"),
        ],
    },
    {
        "key": "co_buy",
        "name": "Explain a co-buy",
        "subject_kind": "co_buy",
        "summary": "What the table is buying together, how it works, and how to join. Seats and closing time are read from the table.",
        "best_for": "Bulk buying, shared transport, group sourcing",
        "slides": [
            _slide("cover", "Cover", "Say what is being bought, and by how many."),
            _slide("story", "What we are buying", "The item, the quantity and why together is cheaper.",
                   heading="What we are buying"),
            _slide("list", "How it works", "The steps, in order.",
                   heading="How it works",
                   bullets=["Join the table", "We order together", "Collect on market day"]),
            _slide("action", "Join the table", "The button opens the table.",
                   heading="Take a seat", cta_label="Open the table"),
        ],
    },
    {
        "key": "seller",
        "name": "Introduce a seller",
        "subject_kind": "seller",
        "summary": "Who you are, what you sell and why people buy from you. Your page, location and categories are read from your profile.",
        "best_for": "New sellers, new lines, a shop that has just moved",
        "slides": [
            _slide("cover", "Cover", "Your name, and the one line that says what you do."),
            _slide("story", "Who we are", "How the business started, in plain words.",
                   heading="Who we are"),
            _slide("list", "What we sell", "Your main lines, one each.",
                   heading="What we sell", bullets=["Fresh produce", "Wholesale", "Delivery"]),
            _slide("quote", "What a buyer says", "A sentence from a real customer."),
            _slide("action", "Visit the page", "The button opens your seller page.",
                   heading="Buy from us", cta_label="Visit the page"),
        ],
    },
    {
        "key": "service",
        "name": "Introduce a service",
        "subject_kind": "service",
        "summary": "What the service includes, how it works and how to book. Price, length and area are read from the listing.",
        "best_for": "Repairs, transport, storage, bookings, professional work",
        "slides": [
            _slide("cover", "Cover", "The service, and who it is for."),
            _slide("list", "What is included", "What a client gets, one line each.",
                   heading="What is included", bullets=["Collection", "Same-day delivery", "Receipt"]),
            _slide("story", "How it works", "From first call to finished job.",
                   heading="How it works"),
            _slide("media", "Show the work", "A photograph of the work, or a short clip.",
                   heading="See the work", media="image"),
            _slide("action", "Book or enquire", "The button opens the service.",
                   heading="Book it", cta_label="See the service"),
        ],
    },
    {
        "key": "group",
        "name": "Introduce a group",
        "subject_kind": "group",
        "summary": "Who the group is for, what members do together, and how to join. Member count and region are read from the group.",
        "best_for": "Trade groups, regional networks, sourcing circles",
        "slides": [
            _slide("cover", "Cover", "The group's name, and who it is for."),
            _slide("story", "Who we are", "Why the group exists.",
                   heading="Who we are"),
            _slide("list", "What we do together", "The things members actually do.",
                   heading="What we do together",
                   bullets=["Source together", "Share transport", "Meet monthly"]),
            _slide("action", "Join the group", "The button opens the group.",
                   heading="Join us", cta_label="Open the group"),
        ],
    },
    {
        "key": "sponsored",
        "name": "Sponsored story",
        "subject_kind": "sponsored",
        "summary": "An advertiser's story with one destination. It is labelled Sponsored everywhere it appears.",
        "best_for": "Brands, suppliers and partners reaching the network",
        "slides": [
            _slide("cover", "Cover", "The headline, and who it is from."),
            _slide("story", "The story", "What you are offering, and why it matters here.",
                   heading="Why this matters"),
            _slide("list", "The offer", "What the reader gets, one line each.",
                   heading="The offer", bullets=["Free delivery", "Trade price", "Warranty"]),
            _slide("action", "Go to the destination", "Where the button goes.",
                   heading="Find out more", cta_label="Visit the partner"),
        ],
    },
)

_BY_KEY = {template["key"]: template for template in TEMPLATES}


def get(key: str) -> dict | None:
    """One template by key, or None."""
    return _BY_KEY.get(key)


def public_catalog() -> list[dict]:
    """The catalogue as the client receives it — the same objects, in order."""
    return [
        {
            **template,
            "category": template["subject_kind"],
            "category_label": CATEGORIES[template["subject_kind"]],
            "attachment": ATTACHMENT_LABELS[template["subject_kind"]],
        }
        for template in TEMPLATES
    ]
