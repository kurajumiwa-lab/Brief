from fastapi import HTTPException
from sqlalchemy import delete, select
from app.config import settings
from app.models.vendor import Vendor
from app.modules.social_connections import tiktok as provider
from app.modules.social_connections.models import TikTokLink, TikTokState


async def owner_lock(db, vid):
    return await db.scalar(
        select(Vendor).where(Vendor.id == vid).with_for_update().execution_options(populate_existing=True)
    )


async def unlink_locked(db, vendor):
    """Forget the link in the caller's transaction (including account closure)."""
    link = await db.get(TikTokLink, vendor.id)
    await db.execute(delete(TikTokState).where(TikTokState.vendor_id == vendor.id))
    revoked = False
    if link:
        try:
            if link.sealed:
                await provider.request(
                    'POST',
                    '/oauth/revoke/',
                    data={
                        'client_key': settings.TIKTOK_CLIENT_KEY,
                        'client_secret': settings.TIKTOK_CLIENT_SECRET,
                        'token': provider.tokens(link)[0],
                    },
                )
                revoked = True
        except (provider.ProviderError, HTTPException):
            pass  # always forget locally; tell the owner if TikTok could not confirm
        await db.delete(link)
    return revoked
