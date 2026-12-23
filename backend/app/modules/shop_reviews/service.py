"""Rules for a member's review of a shop.

  · any member may review any shop except their own;
  · one review per member per shop — a second is an edit, not a second voice;
  · a member who already rated one of the shop's branches on MarketTrust is
    pointed at that review instead, so one person's opinion is counted once;
  · a review is published when it is written: a member is accountable for it;
  · the shop's rating is the mean of every published review of it — these and
    the branch reviews that already exist — kept on the shop row so a listing
    can be ordered by it without an aggregate join.
"""

import uuid
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.vendor import Vendor
from app.modules.shop_reviews.models import ShopReview
from app.modules.trust.models import BusinessReview, TrustBranch

COMMENT_MAX = 1000
REVIEW_LIMIT = 100
#: The rating a shop must hold for its listings to be shown first.
PRIORITY_RATING = 5.0


class ReviewError(Exception):
    """A rule was broken. `status` is the HTTP code the router should return."""

    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.status = status


def five_star(avg, count) -> bool:
    """Is this a five-star shop? No reviews is not a rating, so it is not."""
    return avg is not None and int(count or 0) > 0 and float(avg) >= PRIORITY_RATING


def is_priority(vendor) -> bool:
    """A shop with a five-star average is shown first."""
    return five_star(getattr(vendor, "rating_avg", None), getattr(vendor, "rating_count", 0))


def _clean(rating, comment) -> tuple[int, Optional[str]]:
    try:
        stars = int(rating)
    except (TypeError, ValueError):
        raise ReviewError("A rating is from 1 to 5 stars.")
    if not 1 <= stars <= 5:
        raise ReviewError("A rating is from 1 to 5 stars.")
    text = (comment or "").strip() or None
    if text and len(text) > COMMENT_MAX:
        raise ReviewError(f"A review can be at most {COMMENT_MAX} characters.")
    return stars, text


async def _shop(db: AsyncSession, shop_id: uuid.UUID) -> Vendor:
    shop = await db.get(Vendor, shop_id)
    if shop is None or shop.fraud_suspended_at is not None or (shop.vendor_handle or "").startswith("closed_"):
        raise ReviewError("That shop is not on the network.", status=404)
    return shop


async def _shop_by_handle(db: AsyncSession, handle: str) -> Vendor:
    shop = (await db.execute(
        select(Vendor).where(func.lower(Vendor.vendor_handle) == (handle or "").strip().lower())
    )).scalars().first()
    if shop is None or shop.fraud_suspended_at is not None or (shop.vendor_handle or "").startswith("closed_"):
        raise ReviewError("That shop is not on the network.", status=404)
    return shop


async def _mine(db: AsyncSession, shop_id: uuid.UUID, reviewer_id: uuid.UUID) -> Optional[ShopReview]:
    return (await db.execute(
        select(ShopReview).where(ShopReview.shop_vendor_id == shop_id, ShopReview.reviewer_vendor_id == reviewer_id)
    )).scalar_one_or_none()


async def has_branch_review(db: AsyncSession, shop_id: uuid.UUID, reviewer_id: uuid.UUID) -> bool:
    """Has this member already rated one of this shop's branches?"""
    branches = select(TrustBranch.id).where(TrustBranch.vendor_id == shop_id)
    found = await db.execute(
        select(BusinessReview.id).where(
            BusinessReview.branch_id.in_(branches),
            BusinessReview.reviewer_vendor_id == reviewer_id,
            BusinessReview.is_current.is_(True),
        ).limit(1)
    )
    return found.first() is not None


async def refresh_rating(db: AsyncSession, shop_id: uuid.UUID) -> tuple[Optional[float], int]:
    """Recount a shop's rating from every published review of it.

    Called after every write here, and by MarketTrust after a branch review is
    published, held or removed, so the two systems can never disagree.
    """
    shop = await db.get(Vendor, shop_id)
    if shop is None:
        return None, 0
    member_sum, member_n = (await db.execute(
        select(func.coalesce(func.sum(ShopReview.rating), 0), func.count(ShopReview.id))
        .where(ShopReview.shop_vendor_id == shop_id, ShopReview.status == "published")
    )).one()
    branches = select(TrustBranch.id).where(TrustBranch.vendor_id == shop_id, TrustBranch.status == "active")
    branch_sum, branch_n = (await db.execute(
        select(func.coalesce(func.sum(BusinessReview.rating), 0), func.count(BusinessReview.id))
        .where(BusinessReview.branch_id.in_(branches), BusinessReview.is_current.is_(True),
               BusinessReview.status == "published")
    )).one()
    count = int(member_n) + int(branch_n)
    shop.rating_count = count
    shop.rating_avg = round((float(member_sum) + float(branch_sum)) / count, 2) if count else None
    await db.flush()
    return (None if shop.rating_avg is None else float(shop.rating_avg)), count


async def write(db: AsyncSession, reviewer: Vendor, shop_id: uuid.UUID, rating, comment) -> ShopReview:
    shop = await _shop(db, shop_id)
    if shop.id == reviewer.id:
        raise ReviewError("You cannot review your own shop.", status=403)
    stars, text = _clean(rating, comment)
    if await _mine(db, shop.id, reviewer.id) is not None:
        raise ReviewError("You have already reviewed this shop. Edit that review instead.", status=409)
    if await has_branch_review(db, shop.id, reviewer.id):
        raise ReviewError("You already rated this shop's branch on its trust page. Edit that review instead.",
                          status=409)
    review = ShopReview(shop_vendor_id=shop.id, reviewer_vendor_id=reviewer.id, rating=stars, comment=text)
    db.add(review)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise ReviewError("You have already reviewed this shop. Edit that review instead.", status=409)
    await refresh_rating(db, shop.id)
    return review


async def edit(db: AsyncSession, reviewer: Vendor, shop_id: uuid.UUID, rating, comment) -> ShopReview:
    shop = await _shop(db, shop_id)
    review = await _mine(db, shop.id, reviewer.id)
    if review is None:
        raise ReviewError("You have not reviewed this shop yet.", status=404)
    review.rating, review.comment = _clean(rating, comment)
    await db.flush()
    await refresh_rating(db, shop.id)
    return review


async def remove(db: AsyncSession, reviewer: Vendor, shop_id: uuid.UUID) -> None:
    shop = await _shop(db, shop_id)
    review = await _mine(db, shop.id, reviewer.id)
    if review is None:
        raise ReviewError("You have not reviewed this shop yet.", status=404)
    await db.delete(review)
    await db.flush()
    await refresh_rating(db, shop.id)


def _shop_out(shop: Vendor) -> dict:
    avg = getattr(shop, "rating_avg", None)
    return {
        "id": str(shop.id),
        "handle": shop.vendor_handle,
        "business_name": shop.business_name,
        "rating_avg": None if avg is None else float(avg),
        "rating_count": int(getattr(shop, "rating_count", 0) or 0),
        "five_star": is_priority(shop),
    }


async def read(db: AsyncSession, shop: Vendor, viewer: Optional[Vendor]) -> dict:
    """A shop's reviews, newest first: what members wrote here, and what
    customers and members wrote about its checked branches."""
    member_rows = (await db.execute(
        select(ShopReview, Vendor)
        .join(Vendor, Vendor.id == ShopReview.reviewer_vendor_id)
        .where(ShopReview.shop_vendor_id == shop.id, ShopReview.status == "published")
        .order_by(ShopReview.created_at.desc())
        .limit(REVIEW_LIMIT)
    )).all()
    reviews = [{
        "id": str(r.id),
        "source": "member",
        "rating": int(r.rating),
        "comment": r.comment,
        "verified": False,
        "created_at": r.created_at.isoformat(),
        "updated_at": r.updated_at.isoformat() if r.updated_at else None,
        "reviewer": {"id": str(v.id), "handle": v.vendor_handle, "name": v.business_name},
        "mine": viewer is not None and v.id == viewer.id,
    } for r, v in member_rows]

    branch_rows = (await db.execute(
        select(BusinessReview, TrustBranch, Vendor)
        .join(TrustBranch, TrustBranch.id == BusinessReview.branch_id)
        .outerjoin(Vendor, Vendor.id == BusinessReview.reviewer_vendor_id)
        .where(TrustBranch.vendor_id == shop.id, TrustBranch.status == "active",
               BusinessReview.is_current.is_(True), BusinessReview.status == "published")
        .order_by(BusinessReview.created_at.desc())
        .limit(REVIEW_LIMIT)
    )).all()
    for r, branch, author in branch_rows:
        reviews.append({
            "id": str(r.id),
            "source": "branch",
            "rating": int(r.rating),
            "comment": r.comment,
            # A till code was used for this one; a member's word alone was not.
            "verified": r.evidence_tier == "confirmed_token",
            "created_at": r.created_at.isoformat(),
            "updated_at": None,
            "branch": {"id": str(branch.id), "name": branch.branch_name},
            # A customer with no account is never named, here or anywhere.
            "reviewer": ({"id": str(author.id), "handle": author.vendor_handle, "name": author.business_name}
                         if author is not None else None),
            "mine": False,
        })
    reviews.sort(key=lambda item: item["created_at"], reverse=True)

    branches = (await db.execute(
        select(TrustBranch).where(TrustBranch.vendor_id == shop.id, TrustBranch.status == "active")
        .order_by(TrustBranch.branch_name)
    )).scalars().all()
    mine = await _mine(db, shop.id, viewer.id) if viewer is not None and viewer.id != shop.id else None

    # The honest histogram: every published review of this shop, member and
    # till-code branch alike — the same rows refresh_rating() counts, so the
    # bars can never disagree with the average.
    distribution = {str(stars): 0 for stars in range(5, 0, -1)}
    member_hist = (await db.execute(
        select(ShopReview.rating, func.count(ShopReview.id))
        .where(ShopReview.shop_vendor_id == shop.id, ShopReview.status == "published")
        .group_by(ShopReview.rating)
    )).all()
    for stars, n in member_hist:
        key = str(int(stars))
        if key in distribution:
            distribution[key] += int(n)
    branch_ids = select(TrustBranch.id).where(
        TrustBranch.vendor_id == shop.id, TrustBranch.status == "active")
    branch_hist = (await db.execute(
        select(BusinessReview.rating, func.count(BusinessReview.id))
        .where(BusinessReview.branch_id.in_(branch_ids), BusinessReview.is_current.is_(True),
               BusinessReview.status == "published")
        .group_by(BusinessReview.rating)
    )).all()
    for stars, n in branch_hist:
        key = str(int(stars))
        if key in distribution:
            distribution[key] += int(n)

    return {
        "shop": _shop_out(shop),
        "reviews": reviews[:REVIEW_LIMIT],
        "distribution": distribution,
        "branches": [{"id": str(b.id), "name": b.branch_name} for b in branches],
        "mine": None if mine is None else {
            "id": str(mine.id), "rating": int(mine.rating), "comment": mine.comment,
            "created_at": mine.created_at.isoformat(),
        },
        "can_review": viewer is not None and viewer.id != shop.id,
    }
