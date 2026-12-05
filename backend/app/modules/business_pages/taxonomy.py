"""What a business page can be found under: categories, tags and its status.

Categories are the doors a visitor opens; tags are the words a visitor types.
The ten categories are the ones the directory shows first. A page may name a
category that is not one of the ten — an existing page already does — and the
directory lists it under its own name rather than pretending it is one of them.

Nothing here is a claim about a business. A tag is the owner's word, a category
is the owner's choice, and a status is what the owner has done with the page.
"""

#: The ten categories the directory leads with, in the order they are shown.
BUSINESS_CATEGORIES = (
    "Restaurants",
    "Furniture",
    "Fashion",
    "Beauty & Spa",
    "Cleaning",
    "Construction",
    "Electronics",
    "Professional services",
    "Rentals",
    "Events",
)

#: Tags a new page is offered. An owner may type any other tag.
SUGGESTED_TAGS = (
    "Affordable",
    "Home delivery",
    "Same-day service",
    "Local business",
    "Premium",
    "24 hours",
)

MAX_TAGS = 12
MAX_TAG_LENGTH = 40

#: draft — only its owner can see it. published — listed and public.
#: unpublished — not listed; the direct link still works.
PAGE_STATUSES = ("draft", "published", "unpublished")

#: How many followers make a page "Popular". The number is shown beside the
#: badge, so the word is never the only thing carrying the claim.
POPULAR_FOLLOWERS = 5
