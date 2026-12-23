import csv
import io
import logging
import math
from datetime import datetime, timezone
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.discovery_visibility import discoverable
from app.database import get_db
from app.models.notification import NotificationType
from app.models.stock import MovementStatus, QualityStatus, StockItem, StockMovement, StockReservation, StockSource
from app.models.vendor import Vendor
from app.models.vendor_list import VendorList, VendorListMembership
from app.routes.auth import get_current_vendor
from app.services import notification_service, patron_service, stock_engine
from app.services.media_urls import MediaUrlError, clean_image_urls
from app.services.storage import is_public_url

# What a vendor may set on their own stock; `patron_verified` only comes from a patron.
VENDOR_SETTABLE_QUALITY = {QualityStatus.UNVERIFIED, QualityStatus.SELF_DECLARED, QualityStatus.LAB_CERTIFIED}


def _naive_utc(v):
    """Browsers send `...Z`; the columns are TIMESTAMP WITHOUT TIME ZONE."""
    if isinstance(v, str) and v.strip():
        v = datetime.fromisoformat(v.strip().replace("Z", "+00:00"))
    if isinstance(v, datetime) and v.tzinfo is not None:
        v = v.astimezone(timezone.utc).replace(tzinfo=None)
    return v or None

router = APIRouter()
log = logging.getLogger("brief.stock")


#: The only payment promises a line may carry (migration 0107). Codes, not
#: free text: the chip a buyer sees is exactly what the seller ticked. Money
#: always moves directly between the two of them — `pay_in_3` is a seller-
#: declared plan, never platform credit.
PAYMENT_METHOD_CODES = ("mpesa_paybill", "mpesa_till", "cash", "bank", "card", "pay_in_3")


def _clean_payment_methods(value):
    if value is None:
        return None
    if not isinstance(value, list):
        raise ValueError("payment_methods must be a list of codes")
    cleaned = []
    for code in value:
        if code not in PAYMENT_METHOD_CODES:
            raise ValueError(f"unknown payment method: {code!r}")
        if code not in cleaned:
            cleaned.append(code)
    return cleaned


class StockItemCreate(BaseModel):
    name: str = Field(min_length=1, max_length=300)
    sku: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    description: Optional[str] = None
    quantity_in_stock: int = Field(0, ge=0)
    unit_of_measure: str = "units"
    cost_price: Optional[float] = None
    wholesale_price: Optional[float] = None
    unit_price: Optional[float] = None
    min_order_quantity: int = Field(1, ge=1)
    bulk_discount_tiers: list = []
    visible_to_network: bool = True
    visible_to_groups: list = []
    images: list = []
    specifications: dict = {}
    tags: list[str] = []

    @field_validator("images", mode="before")
    @classmethod
    def _check_images(cls, value):
        # A photo is a served path or an absolute URL. `data:` and `blob:` are
        # refused by name — see `app/services/media_urls.py` for the bug that
        # made this necessary.
        try:
            return clean_image_urls(value)
        except MediaUrlError as exc:
            raise ValueError(str(exc))
    # Quality verification (v2.1 §3.1)
    quality_status: Optional[QualityStatus] = None
    spec_sheet_url: Optional[str] = Field(None, max_length=500)
    batch_number: Optional[str] = Field(None, max_length=100)
    origin_country: Optional[str] = Field(None, max_length=100)
    expiry_date: Optional[datetime] = None

    _expiry = field_validator("expiry_date", mode="before")(lambda cls, v: _naive_utc(v))

    # Buyer-facing terms (migration 0106). Seller-declared; null = not on file.
    warranty_days: Optional[int] = Field(None, ge=0, le=3650)
    returns_days: Optional[int] = Field(None, ge=0, le=365)
    delivery_note: Optional[str] = Field(None, min_length=1, max_length=200)
    # Payment codes (migration 0107); null = not on file, [] = none promised.
    payment_methods: Optional[list[str]] = None

    _payments = field_validator("payment_methods", mode="before")(
        lambda cls, v: _clean_payment_methods(v)
    )

    # Bundles + gifting (migration 0108). Null = not declared.
    is_bundle: Optional[bool] = None
    bundle_contents: Optional[str] = Field(None, min_length=1, max_length=200)
    diaspora_gift: Optional[bool] = None


class StockItemUpdate(BaseModel):
    name: Optional[str] = None
    sku: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    description: Optional[str] = None
    quantity_in_stock: Optional[int] = Field(None, ge=0)
    unit_of_measure: Optional[str] = None
    cost_price: Optional[float] = None
    wholesale_price: Optional[float] = None
    unit_price: Optional[float] = None
    min_order_quantity: Optional[int] = Field(None, ge=1)
    bulk_discount_tiers: Optional[list] = None
    visible_to_network: Optional[bool] = None
    visible_to_groups: Optional[list] = None
    images: Optional[list] = None
    specifications: Optional[dict] = None

    @field_validator("images", mode="before")
    @classmethod
    def _check_images(cls, value):
        if value is None:
            return None
        try:
            return clean_image_urls(value)
        except MediaUrlError as exc:
            raise ValueError(str(exc))
    tags: Optional[list[str]] = None
    quality_status: Optional[QualityStatus] = None
    spec_sheet_url: Optional[str] = Field(None, max_length=500)
    batch_number: Optional[str] = Field(None, max_length=100)
    origin_country: Optional[str] = Field(None, max_length=100)
    expiry_date: Optional[datetime] = None

    _expiry = field_validator("expiry_date", mode="before")(lambda cls, v: _naive_utc(v))

    # Buyer-facing terms (migration 0106). Explicit null CLEARS the field.
    warranty_days: Optional[int] = Field(None, ge=0, le=3650)
    returns_days: Optional[int] = Field(None, ge=0, le=365)
    delivery_note: Optional[str] = Field(None, min_length=1, max_length=200)
    payment_methods: Optional[list[str]] = None

    _payments = field_validator("payment_methods", mode="before")(
        lambda cls, v: _clean_payment_methods(v)
    )

    # Bundles + gifting (migration 0108). Explicit null clears.
    is_bundle: Optional[bool] = None
    bundle_contents: Optional[str] = Field(None, min_length=1, max_length=200)
    diaspora_gift: Optional[bool] = None


class StockItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    vendor_id: str
    vendor_handle: str
    vendor_business: str
    name: str
    sku: Optional[str]
    category: Optional[str]
    subcategory: Optional[str] = None
    description: Optional[str] = None
    quantity_in_stock: int
    quantity_reserved: int
    quantity_available: int
    unit_of_measure: str
    cost_price: Optional[float] = None
    wholesale_price: Optional[float]
    unit_price: Optional[float]
    min_order_quantity: int
    bulk_discount_tiers: list
    source: str
    visible_to_network: bool
    tags: list
    images: list = []
    last_pos_sync: Optional[str] = None
    updated_at: Optional[str] = None
    # Quality verification (v2.1 §3.1)
    quality_status: str = "unverified"
    spec_sheet_url: Optional[str] = None
    batch_number: Optional[str] = None
    origin_country: Optional[str] = None
    expiry_date: Optional[str] = None
    verified_by_vendor_id: Optional[str] = None
    verified_at: Optional[str] = None
    # Buyer-facing terms (migration 0106) + payment codes (0107)
    warranty_days: Optional[int] = None
    returns_days: Optional[int] = None
    delivery_note: Optional[str] = None
    payment_methods: Optional[list[str]] = None
    is_bundle: Optional[bool] = None
    bundle_contents: Optional[str] = None
    diaspora_gift: Optional[bool] = None
    # Supplier reliability (v2.1 §4.4)
    vendor_network_score: float = 0.0
    vendor_parasitism_index: float = 0.0
    vendor_fulfillment_rate: Optional[float] = None
    vendor_is_patron: bool = False


class SourceRequest(BaseModel):
    """When a vendor wants to source (buy) from another vendor's stock"""
    quantity: int = Field(gt=0)
    proposed_price: Optional[float] = Field(None, ge=0)
    notes: Optional[str] = None


class MovementOut(BaseModel):
    id: str
    stock_item_id: str
    stock_name: str
    sku: Optional[str]
    from_vendor_id: str
    from_handle: str
    to_vendor_id: str
    to_handle: str
    quantity: int
    unit_price: Optional[float]
    total_value: Optional[float]
    movement_type: str
    status: str
    notes: Optional[str]
    created_at: str
    confirmed_at: Optional[str] = None
    shipped_at: Optional[str] = None
    completed_at: Optional[str]
    hold_expires_at: Optional[str] = None
    direction: str  # incoming (I am buying) | outgoing (I am supplying)


# ── reading a shelf line ──────────────────────────────────────────────────────
#
# A row can be older than the code that reads it. `tags` was JSONB before it
# was a list, a POS connector writes what its vendor's till says, and a row
# restored from a backup may carry a NULL in a column added later. None of that
# is a reason to fail a request: a shape we did not expect is a fact to render
# around, not an exception to raise.
#
# This matters more than it looks. `network-stock` lists *other people's* rows,
# so one unreadable item took down the whole shelf for every reader — the
# failure was permanent, because nothing in the app could ever clean it up.
# The serialiser below cannot raise on a shape.


def _enum_value(value, fallback: str) -> str:
    """An Enum member, the stored label, a plain string or None — all of them
    mean the same thing to a reader, so all of them are answered."""
    if value is None:
        return fallback
    text_value = getattr(value, "value", value)
    if text_value is None or text_value == "":
        return fallback
    return str(text_value)


def _as_list(value) -> list:
    """JSONB holds whatever was written. A list is the useful shape; anything
    else is wrapped rather than dropped, so no data disappears silently."""
    if value is None:
        return []
    if isinstance(value, list):
        return value
    if isinstance(value, tuple):
        return list(value)
    if isinstance(value, (str, bytes)):
        return [value] if value else []
    return [value]


def _iso(value):
    """A datetime, a date, a string or None → an ISO string or None."""
    if value is None:
        return None
    if isinstance(value, str):
        return value
    try:
        return value.isoformat()
    except AttributeError:
        return str(value)


def _count(value) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def _text(value, fallback: str = "") -> str:
    return value if isinstance(value, str) and value else fallback


def _finite(value, fallback: float = 0.0) -> float:
    """A NaN or infinite score cannot be encoded as JSON, and a score that
    cannot be encoded takes the whole response with it. Answer with the neutral
    value instead: the number is missing, not the shelf."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return fallback
    return number if math.isfinite(number) else fallback


def stock_out(i: StockItem, v: Vendor) -> StockItemOut:
    return StockItemOut(
        id=str(i.id),
        vendor_id=str(v.id),
        vendor_handle=_text(v.vendor_handle),
        vendor_business=_text(v.business_name, "A business"),
        name=_text(i.name, "Stock item"),
        sku=i.sku,
        category=i.category,
        subcategory=i.subcategory,
        description=i.description,
        quantity_in_stock=_count(i.quantity_in_stock),
        quantity_reserved=_count(i.quantity_reserved),
        quantity_available=_count(i.quantity_available),
        unit_of_measure=_text(i.unit_of_measure, "units"),
        cost_price=i.cost_price,
        wholesale_price=i.wholesale_price,
        unit_price=i.unit_price,
        min_order_quantity=_count(i.min_order_quantity) or 1,
        bulk_discount_tiers=_as_list(i.bulk_discount_tiers),
        source=_enum_value(i.source, "manual_entry"),
        visible_to_network=bool(i.visible_to_network),
        tags=_as_list(i.tags),
        images=_as_list(i.images),
        last_pos_sync=_iso(i.last_pos_sync),
        updated_at=_iso(i.updated_at),
        quality_status=_enum_value(i.quality_status, "unverified"),
        spec_sheet_url=i.spec_sheet_url,
        batch_number=i.batch_number,
        origin_country=i.origin_country,
        expiry_date=_iso(i.expiry_date),
        verified_by_vendor_id=str(i.verified_by_vendor_id) if i.verified_by_vendor_id else None,
        verified_at=_iso(i.verified_at),
        # Terms are the newest columns; a degraded or legacy-shaped row may not
        # carry them at all. Missing means "not on file", never an error.
        warranty_days=getattr(i, "warranty_days", None),
        returns_days=getattr(i, "returns_days", None),
        delivery_note=getattr(i, "delivery_note", None),
        payment_methods=_as_list(getattr(i, "payment_methods", None)) or None,
        is_bundle=getattr(i, "is_bundle", None),
        bundle_contents=getattr(i, "bundle_contents", None),
        diaspora_gift=getattr(i, "diaspora_gift", None),
        vendor_network_score=_finite(v.network_score),
        vendor_parasitism_index=_finite(v.parasitism_index),
        vendor_fulfillment_rate=stock_engine.fulfillment_rate(v),
        vendor_is_patron=bool(v.is_patron),
    )


def stock_out_many(pairs) -> list[StockItemOut]:
    """Describe every readable row; leave out one that still cannot be
    described, and say which one in the log.

    The alternative — and what this replaced — is a 500 for the whole list
    because of one row. On a shelf of other people's stock, that meant a single
    legacy item nobody could see or fix made the entire network look broken.
    A missing card is a smaller lie than an empty market."""
    out: list[StockItemOut] = []
    for item, vendor in pairs:
        try:
            out.append(stock_out(item, vendor))
        except Exception:  # a row is not a request; it must not become one
            log.warning(
                "stock item %s could not be described and was left out of the shelf",
                getattr(item, "id", "?"),
                exc_info=True,
            )
    return out


def apply_quality_fields(item: StockItem, data: dict, is_new: bool) -> None:
    """Shared by create/update: vendors may declare or certify their own stock,
    never patron-verify it. Changing the batch or spec sheet of a
    patron-verified line drops it back to self-declared — a verification is
    tied to the batch that was inspected."""
    status = data.pop("quality_status", None)
    provenance_changed = False
    for field in ("spec_sheet_url", "batch_number", "origin_country", "expiry_date"):
        if field in data:
            value = data.pop(field)
            if field == "spec_sheet_url" and value and not is_public_url(value):
                raise HTTPException(400, "spec_sheet_url must be an uploaded file URL or https link")
            if getattr(item, field) != value:
                provenance_changed = True
            setattr(item, field, value)

    current = item.quality_status or QualityStatus.UNVERIFIED
    if status is not None:
        if status not in VENDOR_SETTABLE_QUALITY:
            raise HTTPException(400, "Only a patron can mark stock patron_verified (POST /stock/{id}/patron-verify)")
        if status == QualityStatus.LAB_CERTIFIED and not item.spec_sheet_url:
            raise HTTPException(400, "lab_certified needs a spec sheet or certificate (spec_sheet_url)")
        if status != current and current == QualityStatus.PATRON_VERIFIED:
            item.verified_by_vendor_id = None
            item.verified_at = None
        item.quality_status = status
    elif provenance_changed and current == QualityStatus.PATRON_VERIFIED:
        item.quality_status = QualityStatus.SELF_DECLARED
        item.verified_by_vendor_id = None
        item.verified_at = None
    elif current == QualityStatus.UNVERIFIED and (item.batch_number or item.spec_sheet_url):
        item.quality_status = QualityStatus.SELF_DECLARED
    if item.quality_status is None:
        item.quality_status = QualityStatus.UNVERIFIED


def _movement_out(m: StockMovement, item: StockItem, frm: Vendor, to: Vendor, me: Vendor, hold_expires_at=None) -> MovementOut:
    return MovementOut(
        id=str(m.id), stock_item_id=str(item.id), stock_name=item.name, sku=item.sku,
        from_vendor_id=str(frm.id), from_handle=frm.vendor_handle,
        to_vendor_id=str(to.id), to_handle=to.vendor_handle,
        quantity=m.quantity, unit_price=m.unit_price, total_value=m.total_value,
        movement_type=m.movement_type, status=m.status, notes=m.notes,
        created_at=m.created_at.isoformat(), completed_at=m.completed_at.isoformat() if m.completed_at else None,
        confirmed_at=m.confirmed_at.isoformat() if m.confirmed_at else None,
        shipped_at=m.shipped_at.isoformat() if m.shipped_at else None,
        hold_expires_at=hold_expires_at.isoformat() if hold_expires_at else None,
        direction="incoming" if m.to_vendor_id == me.id else "outgoing",
    )


@router.post("/add", status_code=201)
async def add_stock(
    data: StockItemCreate,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Add stock. This is NOT a listing. This is what's on your shelf."""
    payload = data.model_dump()
    quality = {k: payload.pop(k) for k in ("quality_status", "spec_sheet_url", "batch_number", "origin_country", "expiry_date")}
    item = StockItem(
        vendor_id=vendor.id,
        source=StockSource.MANUAL_ENTRY,
        quantity_available=data.quantity_in_stock,
        **payload,
    )
    apply_quality_fields(item, {k: v for k, v in quality.items() if v is not None}, is_new=True)
    db.add(item)
    await db.commit()
    return {"message": "Stock added", "stock_id": str(item.id)}


@router.post("/bulk-import")
async def bulk_import_stock(
    file: UploadFile = File(...),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Import stock from CSV. Headers: name,sku,category,quantity,unit_price,wholesale_price[,cost_price,unit_of_measure,tags,pos_item_id]
    Re-importing the same file updates rows by SKU instead of duplicating them."""
    content = await file.read()
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(400, "CSV must be UTF-8 encoded")
    rows = list(csv.DictReader(io.StringIO(text)))
    if not rows:
        raise HTTPException(400, "CSV has no data rows")

    result = await stock_engine.upsert_from_pos(db, vendor, rows, StockSource.BULK_IMPORT)
    await db.commit()
    return {
        "message": f"Imported {result['added'] + result['updated']} stock items",
        **result,
    }


@router.get("/my-stock", response_model=List[StockItemOut])
async def get_my_stock(
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    items = (await db.execute(
        select(StockItem).where(StockItem.vendor_id == vendor.id).order_by(StockItem.updated_at.desc())
    )).scalars().all()
    return stock_out_many((i, vendor) for i in items)


@router.get("/network-stock", response_model=List[StockItemOut])
async def browse_network_stock(
    category: Optional[str] = None,
    search: Optional[str] = None,
    vendor_handle: Optional[str] = None,
    include_mine: bool = Query(False),
    min_quantity: int = Query(1, ge=0),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Browse stock available across the vendor network.

    Excludes the viewer's own shelf on the general network feed so traders only
    see stock they can source from others, but includes a vendor's own published
    shelf when `vendor_handle` is explicitly requested (e.g. Shop front preview)
    or when `include_mine=True`.
    """
    query = (
        select(StockItem, Vendor)
        .join(Vendor, StockItem.vendor_id == Vendor.id)
        .where(StockItem.visible_to_network.is_(True))
        .where(StockItem.quantity_available >= min_quantity)
    )
    if not vendor_handle:
        query = query.where(discoverable(Vendor))
    if not vendor_handle and not include_mine:
        query = query.where(StockItem.vendor_id != vendor.id)
    if category:
        query = query.where(StockItem.category.ilike(category))
    if vendor_handle:
        query = query.where(Vendor.vendor_handle == vendor_handle.lstrip("@").lower())
    if search:
        query = query.where(or_(
            StockItem.name.ilike(f"%{search}%"),
            StockItem.description.ilike(f"%{search}%"),
            StockItem.sku.ilike(f"%{search}%"),
            StockItem.category.ilike(f"%{search}%"),
            StockItem.subcategory.ilike(f"%{search}%"),
            StockItem.tags.contains([search]),
        ))

    query = query.order_by(StockItem.quantity_available.desc(), StockItem.updated_at.desc()).offset(skip).limit(limit)
    rows = (await db.execute(query)).all()
    return stock_out_many(rows)


@router.get("/categories")
async def stock_categories(
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Distinct categories currently on network shelves."""
    rows = (await db.execute(
        select(StockItem.category).where(
            StockItem.visible_to_network.is_(True), StockItem.category.isnot(None), StockItem.quantity_available > 0
        ).distinct().order_by(StockItem.category)
    )).scalars().all()
    return [c for c in rows if c]


@router.get("/movements", response_model=List[MovementOut])
async def list_movements(
    status: Optional[str] = None,
    direction: Optional[str] = Query(None, pattern="^(incoming|outgoing)$"),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Your sourcing requests (incoming) and the ones made on your stock (outgoing)."""
    from sqlalchemy.orm import aliased
    Frm, To = aliased(Vendor), aliased(Vendor)
    query = (
        select(StockMovement, StockItem, Frm, To)
        .join(StockItem, StockItem.id == StockMovement.stock_item_id)
        .join(Frm, Frm.id == StockMovement.from_vendor_id)
        .join(To, To.id == StockMovement.to_vendor_id)
    )
    if direction == "incoming":
        query = query.where(StockMovement.to_vendor_id == vendor.id)
    elif direction == "outgoing":
        query = query.where(StockMovement.from_vendor_id == vendor.id)
    else:
        query = query.where(or_(StockMovement.to_vendor_id == vendor.id, StockMovement.from_vendor_id == vendor.id))
    if status:
        query = query.where(StockMovement.status == status)
    query = query.order_by(StockMovement.created_at.desc()).limit(200)
    rows = (await db.execute(query)).all()
    # Active holds, so the UI can show when an unconfirmed request lapses.
    pending_ids = [m.id for m, *_ in rows if m.status == MovementStatus.PENDING.value]
    holds = {}
    if pending_ids:
        holds = dict((await db.execute(
            select(StockReservation.movement_id, StockReservation.hold_expires_at).where(
                StockReservation.movement_id.in_(pending_ids), StockReservation.status == "held")
        )).all())
    return [_movement_out(m, item, frm, to, vendor, holds.get(m.id)) for m, item, frm, to in rows]


class AlsoSourcedOut(BaseModel):
    """A line the same buyers sourced, and how many of them shared it."""
    item: StockItemOut
    shared_buyers: int


@router.get("/{stock_id}/also-sourced", response_model=List[AlsoSourcedOut])
async def stock_also_sourced(
    stock_id: UUID,
    limit: int = Query(6, ge=1, le=20),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Lines the same buyers sourced — the shared buyer set, honestly counted.

    Built from received movements only; the buyer's shelf is the only state
    that scores, so nothing here is inferred from a click or a view."""
    if not await db.get(StockItem, stock_id):
        raise HTTPException(404, "Stock item not found")
    rows = await stock_engine.find_also_sourced(db, stock_id, for_vendor=vendor, limit=limit)
    out: list[AlsoSourcedOut] = []
    for item, owner, shared_buyers in rows:
        try:
            out.append(AlsoSourcedOut(item=stock_out(item, owner), shared_buyers=shared_buyers))
        except Exception:  # the stock_out_many rule: a missing card, not a broken list
            log.warning("also-sourced: could not describe stock item %s", item.id)
    return out


@router.get("/{stock_id}/alternatives", response_model=List[StockItemOut])
async def stock_alternatives(
    stock_id: UUID,
    limit: int = Query(10, ge=1, le=50),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Comparable stock from other vendors, cheapest network price first (v2.1 §3.2)."""
    if not await db.get(StockItem, stock_id):
        raise HTTPException(404, "Stock item not found")
    rows = await stock_engine.find_alternatives(db, stock_id, for_vendor=vendor, limit=limit)
    return stock_out_many(rows)


async def _patron_can_verify(db: AsyncSession, patron_vendor: Vendor, item: StockItem) -> bool:
    """A patron may verify stock of a vendor approved onto one of their lists."""
    patron = await patron_service.get_patron(db, patron_vendor)
    if not patron:
        return False
    row = (await db.execute(
        select(VendorListMembership.id)
        .join(VendorList, VendorList.id == VendorListMembership.vendor_list_id)
        .where(VendorList.patron_id == patron.id, VendorListMembership.vendor_id == item.vendor_id,
               VendorListMembership.status == "approved")
    )).first()
    return row is not None


@router.post("/{stock_id}/patron-verify", response_model=StockItemOut)
async def patron_verify_stock(
    stock_id: UUID,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """A patron vouches for this batch. Only for vendors on the patron's lists."""
    item = await db.get(StockItem, stock_id)
    if not item:
        raise HTTPException(404, "Stock item not found")
    if item.vendor_id == vendor.id:
        raise HTTPException(400, "You can't patron-verify your own stock")
    if not vendor.is_patron:
        raise HTTPException(403, "Only patrons verify stock")
    if not await _patron_can_verify(db, vendor, item):
        raise HTTPException(403, "You can only verify stock of businesses approved onto your lists")
    item.quality_status = QualityStatus.PATRON_VERIFIED
    item.verified_by_vendor_id = vendor.id
    item.verified_at = datetime.utcnow()
    await notification_service.create_notification(
        db, item.vendor_id, NotificationType.STOCK_VERIFIED,
        f"@{vendor.vendor_handle} verified your {item.name}" + (f" (batch {item.batch_number})" if item.batch_number else ""),
        "Patron-verified stock ranks higher in comparisons.",
        sender_id=vendor.id, data={"stock_id": item.id, "vendor_handle": vendor.vendor_handle},
    )
    await db.commit()
    await db.refresh(item)
    owner = await db.get(Vendor, item.vendor_id)
    return stock_out(item, owner)


@router.delete("/{stock_id}/patron-verify", response_model=StockItemOut)
async def revoke_patron_verification(
    stock_id: UUID,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    item = await db.get(StockItem, stock_id)
    if not item:
        raise HTTPException(404, "Stock item not found")
    if item.verified_by_vendor_id != vendor.id:
        raise HTTPException(403, "Only the verifying patron can withdraw a verification")
    item.quality_status = QualityStatus.SELF_DECLARED if (item.batch_number or item.spec_sheet_url) else QualityStatus.UNVERIFIED
    item.verified_by_vendor_id = None
    item.verified_at = None
    await db.commit()
    await db.refresh(item)
    owner = await db.get(Vendor, item.vendor_id)
    return stock_out(item, owner)


@router.get("/{stock_id}", response_model=StockItemOut)
async def get_stock_item(
    stock_id: UUID,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    item = await db.get(StockItem, stock_id)
    if not item or (item.vendor_id != vendor.id and not item.visible_to_network):
        raise HTTPException(404, "Stock item not found")
    owner = await db.get(Vendor, item.vendor_id)
    return stock_out(item, owner)


@router.put("/{stock_id}", response_model=StockItemOut)
async def update_stock_item(
    stock_id: UUID,
    data: StockItemUpdate,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    item = await db.get(StockItem, stock_id)
    if not item or item.vendor_id != vendor.id:
        raise HTTPException(404, "Stock item not found")
    payload = data.model_dump(exclude_unset=True)
    quality = {k: payload.pop(k) for k in list(payload) if k in ("quality_status", "spec_sheet_url", "batch_number", "origin_country", "expiry_date")}
    # An explicit null clears a terms field — it is how a seller takes a
    # promise back off the shelf. Every other field keeps its old behaviour.
    clearable = (
        "warranty_days", "returns_days", "delivery_note", "payment_methods",
        "is_bundle", "bundle_contents", "diaspora_gift",
    )
    for field, value in payload.items():
        if value is None and field not in clearable:
            continue
        setattr(item, field, value)
    apply_quality_fields(item, quality, is_new=False)
    stock_engine.recompute_available(item)
    await db.commit()
    await db.refresh(item)
    return stock_out(item, vendor)


@router.delete("/{stock_id}")
async def remove_stock_item(
    stock_id: UUID,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Take a line off the shelf. Refused while a deal on it is still open."""
    item = await db.get(StockItem, stock_id)
    if not item or item.vendor_id != vendor.id:
        raise HTTPException(404, "Stock item not found")
    if item.quantity_reserved > 0:
        raise HTTPException(400, "Stock is reserved by an open sourcing request; settle or cancel it first")
    item.quantity_in_stock = 0
    item.quantity_available = 0
    item.visible_to_network = False
    await db.commit()
    return {"message": "Stock line closed"}


@router.post("/{stock_id}/source", status_code=201)
async def source_from_vendor(
    stock_id: UUID,
    request: SourceRequest,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Source (buy) stock from another vendor. Reserves the quantity until the
    supplier confirms, ships and you receive — or someone cancels."""
    item = await db.get(StockItem, stock_id, with_for_update=True)
    if not item:
        raise HTTPException(404, "Stock item not found")
    try:
        movement = await stock_engine.request_sourcing(
            db, item, vendor, request.quantity, request.proposed_price, request.notes
        )
    except stock_engine.StockError as exc:
        raise HTTPException(exc.status_code, str(exc))
    await db.commit()
    supplier = await db.get(Vendor, item.vendor_id)
    return {
        "message": "Sourcing request sent",
        "movement_id": str(movement.id),
        "status": movement.status,
        "quantity": movement.quantity,
        "unit_price": movement.unit_price,
        "total_value": movement.total_value,
        "from_handle": supplier.vendor_handle if supplier else None,
    }


@router.post("/movements/{movement_id}/{action}")
async def advance_movement(
    movement_id: UUID,
    action: str,
    receipt_code: Optional[str] = Query(None, max_length=12),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """confirm → ship (supplier), receive (buyer), cancel (either, before receipt).
    `receive` moves the goods onto your shelf and scores the relationship."""
    if action not in ("confirm", "ship", "receive", "cancel"):
        raise HTTPException(404, "Unknown action")
    movement = await db.get(StockMovement, movement_id, with_for_update=True)
    if not movement or vendor.id not in (movement.from_vendor_id, movement.to_vendor_id):
        raise HTTPException(404, "Movement not found")
    try:
        await stock_engine.transition(db, movement, action, vendor, receipt_code=receipt_code)
    except stock_engine.StockError as exc:
        raise HTTPException(exc.status_code, str(exc))
    await db.commit()
    if action == "receive":
        try:
            from app.modules.orders.settlement import start_order_settlement
            await start_order_settlement(db, movement.id)
            await db.commit()
        except Exception:
            # Goods receipt is already committed. Provider availability must
            # never roll it back or make the movement appear unreceived.
            await db.rollback()
            log.exception("receipt was saved but settlement could not be queued for order %s", movement.id)
    return {"message": f"Movement {movement.status}", "status": movement.status, "movement_id": str(movement.id)}


# Kept importable for callers that reason about states without the service.
STATES = [s.value for s in MovementStatus]
