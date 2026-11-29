"""Only a member can start or manage a link. The single public GET consumes
server-stored state *and* a separate HttpOnly browser binding before exchange.
"""

import secrets
from datetime import datetime, timedelta
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models.vendor import Vendor
from app.modules.social_connections import tiktok as provider
from app.modules.social_connections.models import TikTokLink, TikTokState
from app.modules.social_connections.service import owner_lock, unlink_locked
from app.routes.auth import get_current_vendor

router = APIRouter()
COOKIE = '__Host-tiktok-link'


class Options(BaseModel):
    model_config = ConfigDict(extra='forbid')
    stats: bool = False


class Sharing(BaseModel):
    model_config = ConfigDict(extra='forbid')
    share: bool


def require_setup():
    if not provider.configured():
        raise HTTPException(503, 'TikTok linking is not enabled on this deployment')


def can_link(vendor):
    return vendor and not vendor.fraud_suspended_at and not vendor.vendor_handle.startswith('closed_')


@router.get('')
async def status(
    response: Response, vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)
):
    response.headers['Cache-Control'] = 'no-store'
    return {
        'enabled': provider.configured(),
        'stats_enabled': settings.TIKTOK_STATS_APPROVED and provider.configured(),
        'account': provider.projection(await db.get(TikTokLink, vendor.id)),
    }


@router.post('/start')
async def start(
    body: Options,
    response: Response,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    require_setup()
    if not can_link(await owner_lock(db, vendor.id)):
        raise HTTPException(403, 'Account unavailable')
    if body.stats and not settings.TIKTOK_STATS_APPROVED:
        raise HTTPException(422, 'Insights permission is unavailable')
    nonce, cookie = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    await db.merge(
        TikTokState(
            vendor_id=vendor.id,
            digest=provider.digest(nonce),
            browser_digest=provider.digest(cookie),
            expires_at=datetime.utcnow() + timedelta(minutes=8),
            requested_stats=body.stats,
        )
    )
    await db.commit()
    response.set_cookie(COOKIE, cookie, max_age=480, secure=True, httponly=True, samesite='lax', path='/')
    response.headers['Cache-Control'] = 'no-store'
    return {
        'url': 'https://www.tiktok.com/v2/auth/authorize/?'
        + urlencode(
            {
                'client_key': settings.TIKTOK_CLIENT_KEY,
                'response_type': 'code',
                'redirect_uri': settings.TIKTOK_REDIRECT_URI,
                'state': nonce,
                'scope': provider.BASIC + (',' + provider.STATS if body.stats else ''),
            }
        )
    }


def finished(outcome):
    # No code, state, provider text or token in the SPA, URL, or referrer.
    response = RedirectResponse(
        '/creator-hub?tiktok=' + outcome,
        status_code=303,
        headers={'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'},
    )
    response.delete_cookie(COOKIE, secure=True, httponly=True, samesite='lax', path='/')
    return response


@router.get('/callback')
async def callback(request: Request, db: AsyncSession = Depends(get_db)):
    require_setup()
    q = request.query_params
    state, binding = q.get('state', ''), request.cookies.get(COOKIE, '')
    if len(q.getlist('state')) != 1 or len(state) != 43 or len(binding) != 43:
        return finished('invalid')
    hashed = provider.digest(state)
    vid = await db.scalar(select(TikTokState.vendor_id).where(TikTokState.digest == hashed))
    if not vid or not can_link(await owner_lock(db, vid)):
        return finished('invalid')
    pending = await db.get(TikTokState, vid)
    if (
        not pending
        or pending.digest != hashed
        or pending.expires_at <= datetime.utcnow()
        or not secrets.compare_digest(pending.browser_digest, provider.digest(binding))
    ):
        return finished('invalid')
    await db.delete(pending)
    outcome = 'denied'
    if not q.get('error') and len(q.getlist('code')) == 1 and 0 < len(q['code']) <= 2048:
        try:
            data = await provider.grant(
                grant_type='authorization_code', code=q['code'], redirect_uri=settings.TIKTOK_REDIRECT_URI
            )
            link = await db.get(TikTokLink, vid)
            subject = data.get('open_id')
            if not link or link.open_id == subject:
                # The same TikTok account must not belong to two members. The
                # unique constraint also closes the cross-member callback race.
                async with db.begin_nested():
                    if not link:
                        link = TikTokLink(vendor_id=vid, open_id=subject, metrics={}, share=False)
                        db.add(link)
                    provider.install(link, data, pending.requested_stats and settings.TIKTOK_STATS_APPROVED)
                    # A new grant may include a wider scope. Even if ownership was
                    # shared before, new insights stay private until shared again.
                    link.share, link.metrics, link.fetched_at = False, {}, None
                    await db.flush()
                outcome = 'linked'
            else:
                outcome = 'disconnect-first'
        except (provider.ProviderError, IntegrityError):
            outcome = 'failed'
    await db.commit()
    return finished(outcome)


@router.post('/sync')
async def sync(vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    require_setup()
    if not can_link(await owner_lock(db, vendor.id)):
        raise HTTPException(403, 'Account unavailable')
    link = await db.get(TikTokLink, vendor.id)
    if not link or not link.sealed:
        raise HTTPException(409, 'Connect TikTok again')
    try:
        if link.refresh_until <= datetime.utcnow():
            raise provider.ProviderError(reconnect=True)
        if link.expires_at <= datetime.utcnow() + timedelta(minutes=2):
            data = await provider.grant(grant_type='refresh_token', refresh_token=provider.tokens(link)[1])
            provider.install(link, data, provider.STATS in link.scopes and settings.TIKTOK_STATS_APPROVED)
        if not settings.TIKTOK_STATS_APPROVED:
            link.scopes, link.metrics = [provider.BASIC], {}
        await provider.fetch_user(link)
    except provider.ProviderError as exc:
        if exc.reconnect:
            link.sealed, link.metrics, link.fetched_at = None, {}, None
        # A successful refresh might have rotated the refresh token even if
        # the subsequent user-info call failed. Do not roll the rotation back.
        await db.commit()
        raise HTTPException(
            409 if exc.reconnect else 502,
            'Reconnect TikTok' if exc.reconnect else 'Could not refresh TikTok data',
        ) from None
    await db.commit()
    return provider.projection(link)


@router.put('/sharing')
async def sharing(
    body: Sharing, vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)
):
    await owner_lock(db, vendor.id)
    link = await db.get(TikTokLink, vendor.id)
    if not link or (body.share and (not can_link(vendor) or not provider.configured() or not link.sealed)):
        raise HTTPException(409, 'No active connection')
    link.share = body.share
    await db.commit()
    return provider.projection(link)


@router.delete('')
async def disconnect(vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    await owner_lock(db, vendor.id)
    revoked = await unlink_locked(db, vendor)
    await db.commit()
    return {'status': 'disconnected', 'provider_revoked': revoked}
