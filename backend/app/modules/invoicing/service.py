"""The invoice lifecycle: draft → issued (numbered, frozen) → credited.

The two hard rules live here, not in the router:

1. **Allocation locks the seller's series row** (`invoice_serials`), so two
   simultaneous issues can never draw the same number, and a number is never
   reused — a voided draft keeps its identity and an issued invoice is never
   edited again.
2. **Totals are computed here.** A client may send lines; it may not send
   arithmetic. Anything a buyer sees as money was computed by
   `schemas.compute_totals` and stored on the row.
"""

from __future__ import annotations

from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.stock import StockItem, StockMovement
from app.models.vendor import Vendor
from app.modules.invoicing import schemas
from app.modules.invoicing.models import (
    SERIES_BY_KIND,
    Invoice,
    InvoiceEvent,
    InvoiceLine,
    InvoiceSerial,
    SellerTaxProfile,
    utc_now,
)


def require_profile(profile: SellerTaxProfile | None) -> SellerTaxProfile:
    if profile is None:
        raise HTTPException(422, "Set up your tax profile before invoicing — it carries the KRA PIN the document must show.")
    return profile


async def get_profile(db: AsyncSession, vendor_id: UUID) -> SellerTaxProfile | None:
    return (await db.execute(
        select(SellerTaxProfile).where(SellerTaxProfile.vendor_id == vendor_id)
    )).scalar_one_or_none()


async def save_profile(db: AsyncSession, actor: Vendor, body: schemas.ProfileIn) -> dict:
    profile = await get_profile(db, actor.id)
    if profile is None:
        profile = SellerTaxProfile(vendor_id=actor.id)
        db.add(profile)
    profile.kra_pin = body.kra_pin
    profile.registered_name = body.registered_name
    profile.address = body.address
    profile.phone = body.phone
    profile.vat_status = body.vat_status
    profile.account_map = body.account_map
    # Pre-create every series counter so the first issue of each kind locks a
    # real row — allocation never races on an insert.
    existing = {row.series for row in (await db.execute(
        select(InvoiceSerial).where(InvoiceSerial.vendor_id == actor.id)
    )).scalars().all()}
    for series in ("A", "C", "D"):
        if series not in existing:
            db.add(InvoiceSerial(vendor_id=actor.id, series=series, next_serial=1))
    await db.commit()
    return _profile(profile)


def _profile(profile: SellerTaxProfile) -> dict:
    return {
        "kra_pin": profile.kra_pin,
        "registered_name": profile.registered_name,
        "address": profile.address,
        "phone": profile.phone,
        "vat_status": profile.vat_status,
        "account_map": profile.account_map or {},
    }


def _number(invoice: Invoice) -> str | None:
    return f"{invoice.series}-{invoice.serial:06d}" if invoice.serial else None


def _line_out(line: InvoiceLine) -> dict:
    return {
        "item_code": line.item_code,
        "description": line.description,
        "quantity": str(line.quantity),
        "unit": line.unit,
        "unit_price_cents": line.unit_price_cents,
        "rate_code": line.rate_code,
        "taxable_cents": line.taxable_cents,
        "tax_cents": line.tax_cents,
    }


def _doc(invoice: Invoice, profile: SellerTaxProfile | None = None) -> dict:
    lines = sorted(invoice.lines or [], key=lambda row: row.position) if invoice.lines else []
    return {
        "id": str(invoice.id),
        "number": _number(invoice),
        "series": invoice.series,
        "serial": invoice.serial,
        "kind": invoice.kind,
        "original_invoice_id": str(invoice.original_invoice_id) if invoice.original_invoice_id else None,
        "status": invoice.status,
        "issued_at": invoice.issued_at.isoformat() if invoice.issued_at else None,
        "buyer_name": invoice.buyer_name,
        "buyer_pin": invoice.buyer_pin,
        "buyer_contact": invoice.buyer_contact,
        "currency": invoice.currency,
        "totals": invoice.totals or {},
        "lines": [_line_out(line) for line in lines],
        "source_movement_id": str(invoice.source_movement_id) if invoice.source_movement_id else None,
        "control_number": invoice.control_number,
        "qr_payload": invoice.qr_payload,
        "fiscalised": bool(invoice.control_number),
        "seller": _profile(profile) if profile else None,
    }


def _line_rows(invoice: Invoice, lines: list[schemas.LineIn]) -> None:
    invoice.lines = []
    for position, line in enumerate(lines):
        taxable, tax = schemas.compute_line(line)
        invoice.lines.append(InvoiceLine(
            position=position,
            item_code=line.item_code,
            description=line.description,
            quantity=line.quantity,
            unit=line.unit,
            unit_price_cents=line.unit_price_cents,
            rate_code=line.rate_code,
            taxable_cents=taxable,
            tax_cents=tax,
        ))


def _validate_lines(profile: SellerTaxProfile, lines: list[schemas.LineIn]) -> None:
    if not lines:
        raise HTTPException(422, "An invoice needs at least one line.")
    try:
        schemas.check_rate_matrix(profile.vat_status, lines)
    except ValueError as err:
        raise HTTPException(422, str(err)) from err


async def _movement_line(db: AsyncSession, actor: Vendor, movement_id: UUID) -> schemas.LineIn:
    """The one-tap path: an order becomes an invoice line."""
    movement = (await db.execute(
        select(StockMovement).where(StockMovement.id == movement_id)
    )).scalar_one_or_none()
    if movement is None:
        raise HTTPException(404, "That order could not be found.")
    if movement.from_vendor_id != actor.id:
        raise HTTPException(422, "You can only invoice your own sales.")
    item = (await db.execute(
        select(StockItem).where(StockItem.id == movement.stock_item_id)
    )).scalar_one_or_none()
    price_cents = int(round((movement.unit_price or 0) * 100))
    return schemas.LineIn(
        item_code=item.sku or "" if item else "",
        description=(item.name if item else "Sale"),
        quantity=Decimal(max(movement.quantity, 1)),
        unit=item.unit_of_measure if item else "units",
        unit_price_cents=price_cents,
        rate_code="out_of_scope",
    )


async def prefill(db: AsyncSession, actor: Vendor, movement_id: UUID) -> dict:
    """What the composer needs to start from an order — ownership-checked."""
    line = await _movement_line(db, actor, movement_id)
    return {
        "movement_id": str(movement_id),
        "item_code": line.item_code,
        "description": line.description,
        "quantity": str(line.quantity),
        "unit": line.unit,
        "unit_price_cents": line.unit_price_cents,
    }


async def create(db: AsyncSession, actor: Vendor, body: schemas.InvoiceIn) -> dict:
    profile = require_profile(await get_profile(db, actor.id))

    lines = list(body.lines)
    if not lines and body.source_movement_id:
        lines = [await _movement_line(db, actor, body.source_movement_id)]
    _validate_lines(profile, lines)

    if body.kind != "sale":
        original = (await db.execute(
            select(Invoice).where(Invoice.id == body.original_invoice_id,
                                 Invoice.vendor_id == actor.id)
        )).scalar_one_or_none()
        if original is None:
            raise HTTPException(404, "The invoice this note corrects could not be found.")
        if original.status != "issued":
            raise HTTPException(422, "A credit or debit note corrects an issued invoice.")

    invoice = Invoice(
        vendor_id=actor.id,
        series=SERIES_BY_KIND[body.kind],
        kind=body.kind,
        original_invoice_id=body.original_invoice_id,
        buyer_name=body.buyer_name,
        buyer_pin=body.buyer_pin or None,
        buyer_contact=body.buyer_contact,
        source_movement_id=body.source_movement_id,
        totals=schemas.compute_totals(lines),
    )
    _line_rows(invoice, lines)
    db.add(invoice)
    await db.flush()
    db.add(InvoiceEvent(invoice_id=invoice.id, event="created", actor_id=actor.id))
    if body.kind != "sale":
        db.add(InvoiceEvent(invoice_id=body.original_invoice_id, event="credited",
                            actor_id=actor.id, detail={"note": str(invoice.id)}))
    await db.commit()
    return await _one(db, invoice.id, actor)


async def update(db: AsyncSession, actor: Vendor, invoice_id: UUID,
                 patch: schemas.InvoicePatch) -> dict:
    invoice = await owned(db, actor, invoice_id)
    if invoice.status != "draft":
        raise HTTPException(422, "An issued invoice never changes. Raise a credit note instead.")
    sent = patch.model_dump(exclude_unset=True)
    if "buyer_name" in sent:
        invoice.buyer_name = patch.buyer_name
    if "buyer_pin" in sent:
        invoice.buyer_pin = patch.buyer_pin or None
    if "buyer_contact" in sent:
        invoice.buyer_contact = patch.buyer_contact or ""
    if "lines" in sent and patch.lines is not None:
        profile = require_profile(await get_profile(db, actor.id))
        _validate_lines(profile, patch.lines)
        _line_rows(invoice, patch.lines)
        invoice.totals = schemas.compute_totals(patch.lines)
    await db.commit()
    return await _one(db, invoice.id, actor)


async def issue(db: AsyncSession, actor: Vendor, invoice_id: UUID) -> dict:
    invoice = await owned(db, actor, invoice_id)
    if invoice.status == "issued":
        raise HTTPException(422, "That invoice already has its number.")
    if invoice.status == "void":
        raise HTTPException(422, "A voided draft cannot be issued.")
    if not invoice.lines:
        raise HTTPException(422, "An invoice needs at least one line.")

    # THE NUMBER. Lock the seller's series row; draw; store. Two issues in
    # the same second still get two different numbers.
    series = invoice.series
    counter = (await db.execute(
        select(InvoiceSerial).where(InvoiceSerial.vendor_id == actor.id,
                                    InvoiceSerial.series == series)
        .with_for_update()
    )).scalar_one_or_none()
    if counter is None:
        counter = InvoiceSerial(vendor_id=actor.id, series=series, next_serial=2)
        serial = 1
        db.add(counter)
    else:
        serial = counter.next_serial
        counter.next_serial = counter.next_serial + 1

    invoice.serial = serial
    invoice.status = "issued"
    invoice.issued_at = utc_now()
    db.add(InvoiceEvent(invoice_id=invoice.id, event="issued", actor_id=actor.id,
                        detail={"number": _number(invoice)}))
    await db.commit()
    return await _one(db, invoice.id, actor)


async def void(db: AsyncSession, actor: Vendor, invoice_id: UUID) -> dict:
    invoice = await owned(db, actor, invoice_id)
    if invoice.status != "draft":
        raise HTTPException(422, "Only a draft can be voided. An issued invoice is corrected with a credit note.")
    invoice.status = "void"
    db.add(InvoiceEvent(invoice_id=invoice.id, event="voided", actor_id=actor.id))
    await db.commit()
    return await _one(db, invoice.id, actor)


async def credit_note(db: AsyncSession, actor: Vendor, invoice_id: UUID,
                      body: schemas.CreditNoteIn) -> dict:
    original = await owned(db, actor, invoice_id)
    if original.kind != "sale" or original.status != "issued":
        raise HTTPException(422, "A credit note corrects an issued sale invoice.")
    profile = require_profile(await get_profile(db, actor.id))

    if body.lines:
        lines = list(body.lines)
    else:
        # Whole-invoice credit: replay the original's lines exactly.
        lines = [
            schemas.LineIn(
                item_code=row.item_code,
                description=row.description,
                quantity=Decimal(str(row.quantity)),
                unit=row.unit,
                unit_price_cents=row.unit_price_cents,
                rate_code=row.rate_code,
            )
            for row in sorted(original.lines, key=lambda r: r.position)
        ]
    _validate_lines(profile, lines)

    # A credit note is a document the moment it exists: it issues immediately,
    # drawing its own number from the C series.
    created = await create(db, actor, schemas.InvoiceIn(
        kind="credit",
        original_invoice_id=original.id,
        buyer_name=body.buyer_name or original.buyer_name,
        buyer_pin=original.buyer_pin or "",
        buyer_contact=original.buyer_contact,
        lines=lines,
    ))
    return await issue(db, actor, UUID(created["id"]))


async def owned(db: AsyncSession, actor: Vendor, invoice_id: UUID) -> Invoice:
    invoice = (await db.execute(
        select(Invoice).where(Invoice.id == invoice_id, Invoice.vendor_id == actor.id)
    )).scalar_one_or_none()
    if invoice is None:
        raise HTTPException(404, "That invoice could not be found.")
    return invoice


async def _one(db: AsyncSession, invoice_id: UUID, actor: Vendor) -> dict:
    invoice = (await db.execute(
        select(Invoice).where(Invoice.id == invoice_id, Invoice.vendor_id == actor.id)
    )).scalar_one_or_none()
    if invoice is None:
        raise HTTPException(404, "That invoice could not be found.")
    profile = await get_profile(db, invoice.vendor_id)
    out = _doc(invoice, profile)
    events = (await db.execute(
        select(InvoiceEvent).where(InvoiceEvent.invoice_id == invoice.id)
        .order_by(InvoiceEvent.at, InvoiceEvent.id)
    )).scalars().all()
    out["events"] = [{"event": e.event, "at": e.at.isoformat(), "detail": e.detail} for e in events]
    return out


async def mine(db: AsyncSession, actor: Vendor, *, status: str = "",
               offset: int = 0, limit: int = 24) -> dict:
    stmt = select(Invoice).where(Invoice.vendor_id == actor.id)
    if status:
        stmt = stmt.where(Invoice.status == status)
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = (await db.execute(
        stmt.order_by(Invoice.created_at.desc(), Invoice.id).offset(offset).limit(limit)
    )).scalars().all()
    profile = await get_profile(db, actor.id)
    return {
        "items": [_doc(row, profile) for row in rows],
        "total": total,
        "offset": offset,
        "limit": limit,
    }
