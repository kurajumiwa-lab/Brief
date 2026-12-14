"""HTTP surface of the invoicing module.

A person reading the OpenAPI page should see a small honest desk: a tax
profile, invoices that move from draft to issued, credit notes that name
their original, and voids that only touch drafts. Print is the frontend's
job (a browser print of the document view); there is no PDF machinery here.
"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.vendor import Vendor
from app.routes.auth import get_current_vendor
from app.modules.invoicing import schemas, service

router = APIRouter(tags=["Invoicing"])

Member = Annotated[Vendor, Depends(get_current_vendor)]
Session = Annotated[AsyncSession, Depends(get_db)]


@router.get("/sellers/{vendor_id}", summary="Public: does this seller issue tax-ready invoices?")
async def seller_badge(vendor_id: UUID, db: Session):
    """The professional money signal, public and PIN-free. A business that
    sends invoices with KRA PIN and serial numbers is a counterparty you can
    put in your books. `vat_status` helps a buyer know what to expect on the
    document; the PIN itself never leaves the authenticated profile routes."""
    profile = await service.get_profile(db, vendor_id)
    if profile is None:
        return {"invoicing": False}
    return {
        "invoicing": True,
        "registered_name": profile.registered_name,
        "vat_status": profile.vat_status,
    }


@router.get("/profile", summary="My tax profile")
async def get_profile(member: Member, db: Session):
    profile = await service.get_profile(db, member.id)
    return {"profile": service._profile(profile) if profile else None}


@router.put("/profile", summary="Create or update my tax profile")
async def save_profile(body: schemas.ProfileIn, member: Member, db: Session):
    return {"profile": await service.save_profile(db, member, body)}


@router.get("/prefill", summary="Draft line from one of my orders")
async def prefill_from_movement(
    member: Member,
    db: Session,
    movement_id: Annotated[UUID, Query()],
):
    return await service.prefill(db, member, movement_id)


@router.post("/invoices", summary="Draft an invoice (sale or, with an original, a note)")
async def create_invoice(body: schemas.InvoiceIn, member: Member, db: Session):
    return {"invoice": await service.create(db, member, body)}


@router.get("/invoices", summary="My invoices")
async def list_invoices(
    member: Member,
    db: Session,
    status: Annotated[str, Query(pattern="^(draft|issued|void)$")] = "",
    offset: int = 0,
    limit: int = 24,
):
    return await service.mine(db, member, status=status, offset=offset, limit=min(limit, 100))


@router.get("/invoices/{invoice_id}", summary="One invoice")
async def get_invoice(invoice_id: UUID, member: Member, db: Session):
    return {"invoice": await service._one(db, invoice_id, member)}


@router.patch("/invoices/{invoice_id}", summary="Edit a draft")
async def patch_invoice(invoice_id: UUID, body: schemas.InvoicePatch, member: Member, db: Session):
    return {"invoice": await service.update(db, member, invoice_id, body)}


@router.post("/invoices/{invoice_id}/issue", summary="Issue — allocate the number and freeze")
async def issue_invoice(invoice_id: UUID, member: Member, db: Session):
    return {"invoice": await service.issue(db, member, invoice_id)}


@router.post("/invoices/{invoice_id}/void", summary="Void a draft (never an issued invoice)")
async def void_invoice(invoice_id: UUID, member: Member, db: Session):
    return {"invoice": await service.void(db, member, invoice_id)}


@router.post("/invoices/{invoice_id}/credit", summary="Credit note against an issued sale")
async def credit_invoice(invoice_id: UUID, body: schemas.CreditNoteIn, member: Member, db: Session):
    return {"invoice": await service.credit_note(db, member, invoice_id, body)}
