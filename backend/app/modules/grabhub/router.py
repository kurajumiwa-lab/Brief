from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Path, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.vendor import Vendor
from app.modules.grabhub import service
from app.modules.grabhub.models import utc_now
from app.modules.grabhub.schemas import OfferIn, ReportIn, ReversalIn
from app.routes.auth import get_current_vendor

router = APIRouter()
Db = Annotated[AsyncSession, Depends(get_db)]
Member = Annotated[Vendor, Depends(get_current_vendor)]
Offset = Annotated[int, Query(ge=0, le=1000000)]
Limit = Annotated[int, Query(ge=1, le=50)]


@router.get('/public/{code}')
async def card(code: Annotated[str, Path(min_length=10, max_length=10)], db: Db):
    return await service.public_card(db, code)


@router.get('/offers')
async def offers(
    view: Literal['discover', 'mine', 'shared'],
    actor: Member,
    db: Db,
    area: Annotated[str, Query(max_length=100)] = '',
    offset: Offset = 0,
    limit: Limit = 20,
):
    return await service.offers(db, actor, view, area, offset, limit)


@router.post('/offers', status_code=201)
async def publish(body: OfferIn, actor: Member, db: Db):
    return await service.publish(db, actor, body)


@router.post('/offers/{oid}/link')
async def share(oid: UUID, actor: Member, db: Db):
    return await service.issue_link(db, actor, oid)


@router.post('/offers/{oid}/retire-link')
async def retire(oid: UUID, actor: Member, db: Db):
    return await service.retire(db, actor, oid)


@router.get('/offers/{oid}/ledger')
async def ledger(oid: UUID, actor: Member, db: Db, offset: Offset = 0, limit: Limit = 20):
    return await service.ledger(db, actor, oid, offset, limit)


@router.post('/offers/{oid}/close')
async def close(oid: UUID, actor: Member, db: Db):
    offer = await service.owned(db, actor, oid, lock=True)
    offer.closed_at = offer.closed_at or utc_now()
    await db.commit()
    return {'status': 'closed'}


@router.post('/offers/{oid}/results', status_code=201)
async def record(oid: UUID, body: ReportIn, response: Response, actor: Member, db: Db):
    result, created = await service.record(db, actor, oid, body)
    response.status_code = 201 if created else 200
    return result


@router.post('/offers/{oid}/results/{rid}/reverse')
async def reverse(oid: UUID, rid: UUID, body: ReversalIn, actor: Member, db: Db):
    return await service.reverse(db, actor, oid, rid, body.reason)
