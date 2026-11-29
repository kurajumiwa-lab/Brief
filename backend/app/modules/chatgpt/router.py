"""Member consent and the private backing store for the separate MCP server.

Browser routes authenticate with normal app sessions; bridge routes accept
only the MCP service credential + a digest of a purpose-bound opaque token.
The MCP service has neither database access nor an app signing key. A service
credential alone cannot list members or select an account. Nothing here mints
an app session, impersonates a user, or forwards their bearer to another API.
"""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models.vendor import Vendor
from app.modules.campaigns.models import Campaign
from app.modules.campaigns.service import allowed_party, live_brief
from app.modules.chatgpt.models import MCPGrant
from app.modules.creators.service import directory_query
from app.routes.auth import get_current_vendor
from app.services.discovery_visibility import discoverable
from app.services.provider_config import https_endpoint

SCOPE = 'creator_market.read'
router = APIRouter()
Hash = Annotated[str, StringConstraints(pattern=r'^[a-f0-9]{64}$', min_length=64, max_length=64)]


def enabled():
    u, r = https_endpoint(settings.MCP_ORIGIN), https_endpoint(settings.MCP_REDIRECT_URI)
    return bool(
        settings.MCP_ENABLED
        and not settings.DEBUG
        and len(settings.MCP_BRIDGE_SECRET.strip()) >= 32
        and settings.MCP_CLIENT_ID.strip()
        and u
        and not u.path
        and r
        and r.path.startswith('/')
    )


def eligible(v):
    return (
        v
        and not v.fraud_suspended_at
        and not v.vendor_handle.startswith('closed_')
        and v.current_role.value != 'dormant'
    )


async def locked_member(db, vid):
    return await db.scalar(
        select(Vendor).where(Vendor.id == vid).with_for_update().execution_options(populate_existing=True)
    )


class Consent(BaseModel):
    model_config = ConfigDict(extra='forbid')
    client_id: str = Field(max_length=160)
    redirect_uri: str = Field(max_length=500)
    resource: str = Field(max_length=500)
    scope: Literal['creator_market.read']
    state: str = Field(min_length=1, max_length=512)
    code_challenge: str = Field(pattern=r'^[A-Za-z0-9_-]{43}$', min_length=43, max_length=43)
    code_challenge_method: Literal['S256']
    allow: bool


@router.get('/connection')
async def connection(vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    row = await db.get(MCPGrant, vendor.id)
    linked = bool(row and row.access_hash and row.grant_expires > datetime.utcnow())
    return {'enabled': enabled(), 'connected': linked, 'scope': SCOPE if linked else None}


@router.post('/consent')
async def consent(
    body: Consent,
    response: Response,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    response.headers['Cache-Control'] = 'no-store'
    if not enabled() or not eligible(await locked_member(db, vendor.id)):
        raise HTTPException(403, 'This connection is unavailable')
    if (
        body.client_id != settings.MCP_CLIENT_ID
        or body.resource != settings.MCP_ORIGIN + '/mcp'
        or body.redirect_uri != settings.MCP_REDIRECT_URI
    ):
        raise HTTPException(400, 'Invalid connection request')
    params = {'state': body.state}
    if body.allow:
        code = secrets.token_urlsafe(32)
        now = datetime.utcnow()
        await db.merge(
            MCPGrant(
                vendor_id=vendor.id,
                client_id=body.client_id,
                resource=body.resource,
                redirect_uri=body.redirect_uri,
                scope=SCOPE,
                challenge=body.code_challenge,
                code_hash=hashlib.sha256(code.encode()).hexdigest(),
                access_hash=None,
                refresh_hash=None,
                access_expires=None,
                code_expires=now + timedelta(minutes=3),
                grant_expires=now + timedelta(days=30),
            )
        )
        await db.commit()
        params['code'] = code
    else:
        params['error'] = 'access_denied'
    return {'redirect': settings.MCP_REDIRECT_URI + '?' + urlencode(params)}


@router.delete('/connection')
async def disconnect(vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    await locked_member(db, vendor.id)
    await db.execute(delete(MCPGrant).where(MCPGrant.vendor_id == vendor.id))
    await db.commit()
    return {'connected': False}


async def service_identity(authorization: str = Header(default='')):
    if not enabled() or not secrets.compare_digest(
        authorization.encode(), ('Bearer ' + settings.MCP_BRIDGE_SECRET).encode()
    ):
        raise HTTPException(401, 'Service authorization required')


bridge = APIRouter(prefix='/bridge', dependencies=[Depends(service_identity)])


class Lookup(BaseModel):
    model_config = ConfigDict(extra='forbid')
    kind: Literal['code', 'access', 'refresh']
    digest: Hash


async def bound_grant(db, key, *, lock=False):
    column = {'code': MCPGrant.code_hash, 'access': MCPGrant.access_hash, 'refresh': MCPGrant.refresh_hash}[
        key.kind
    ]
    now = datetime.utcnow()
    q = (
        select(MCPGrant, Vendor)
        .join(Vendor, Vendor.id == MCPGrant.vendor_id)
        .where(
            column == key.digest,
            MCPGrant.grant_expires > now,
            MCPGrant.resource == settings.MCP_ORIGIN + '/mcp',
            MCPGrant.client_id == settings.MCP_CLIENT_ID,
            MCPGrant.redirect_uri == settings.MCP_REDIRECT_URI,
            MCPGrant.scope == SCOPE,
        )
    )
    if key.kind == 'code':
        q = q.where(MCPGrant.code_expires > now)
    if key.kind == 'access':
        q = q.where(MCPGrant.access_expires > now)
    result = (await db.execute(q.with_for_update(of=MCPGrant) if lock else q)).first()
    if not result or not eligible(result[1]):
        raise HTTPException(401, 'Invalid or expired grant')
    return result


@bridge.post('/lookup')
async def lookup(body: Lookup, db: AsyncSession = Depends(get_db)):
    row, v = await bound_grant(db, body)
    exp = {'code': row.code_expires, 'access': row.access_expires, 'refresh': row.grant_expires}[body.kind]
    result = {
        'expires_at': int(exp.replace(tzinfo=timezone.utc).timestamp()),
        'scopes': [SCOPE],
        'client_id': row.client_id,
        'resource': row.resource,
        'subject': str(v.id),
    }
    if body.kind == 'code':
        result.update(
            code_challenge=row.challenge, redirect_uri=row.redirect_uri, redirect_uri_provided_explicitly=True
        )
    return result


class Exchange(Lookup):
    kind: Literal['code', 'refresh']
    next_access: Hash
    next_refresh: Hash


@bridge.post('/exchange')
async def exchange(body: Exchange, db: AsyncSession = Depends(get_db)):
    row, _ = await bound_grant(db, body, lock=True)
    row.code_hash, row.access_hash, row.refresh_hash = None, body.next_access, body.next_refresh
    row.access_expires = min(datetime.utcnow() + timedelta(minutes=15), row.grant_expires)
    ttl = max(0, int((row.access_expires - datetime.utcnow()).total_seconds()))
    await db.commit()
    return {'expires_in': ttl}


@bridge.post('/revoke')
async def revoke(body: Lookup, db: AsyncSession = Depends(get_db)):
    row, _ = await bound_grant(db, body, lock=True)
    await db.delete(row)
    await db.commit()
    return {}


class Read(Lookup):
    kind: Literal['access']
    tool: Literal['get_profile', 'find_creators', 'browse_campaigns']
    city: str = Field(default='', max_length=100)
    niche: str = Field(default='', max_length=40)
    max_kes: int | None = Field(default=None, strict=True, ge=0, le=100_000_000)


@bridge.post('/read')
async def read(body: Read, db: AsyncSession = Depends(get_db)):
    _, member = await bound_grant(db, body)  # re-check membership, audience, expiry and scope on *every* tool
    if body.tool == 'get_profile':
        return {'id': str(member.id), 'name': member.business_name, 'nickname': '@' + member.vendor_handle}
    if body.tool == 'find_creators':
        from sqlalchemy import func

        from app.modules.creators.models import CreatorProfile

        q = directory_query(member.id, max_price=body.max_kes)
        if body.city.strip():
            q = q.where(func.lower(CreatorProfile.city) == body.city.strip().lower())
        if body.niche.strip():
            q = q.where(CreatorProfile.niches.contains([body.niche.strip().lower()]))
        return {
            'items': [
                {'handle': v.vendor_handle, 'headline': card.headline, 'city': p.city, 'from_kes': price}
                for p, v, card, price in (
                    await db.execute(q.order_by(Vendor.business_name, Vendor.id).limit(20))
                ).all()
            ]
        }
    q = (
        select(Campaign)
        .join(Vendor, Vendor.id == Campaign.owner_id)
        .where(live_brief(), discoverable(Vendor), allowed_party(member.id))
    )
    return {
        'items': [
            {
                'id': str(c.id),
                'title': c.title,
                'objective': c.requirements.get('objective') or c.brief,
                'location': c.location,
                'budget_kes': c.budget_kes,
                'deliverables': c.requirements.get('deliverables'),
                'deadline': c.deadline,
            }
            for c in (await db.scalars(q.order_by(Campaign.created_at.desc(), Campaign.id).limit(20))).all()
        ]
    }


router.include_router(bridge)
