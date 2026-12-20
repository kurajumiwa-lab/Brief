"""The digestive organ: ingest → condense → absorb → distribute.

Autonomic upkeep for the digest (`docs/readers-digest-study.md` §4):

1. **rotate** — keep the habit: if today has no published brief or Business
   Power question, promote the next queued draft (the editor keeps taste; the
   body keeps the rhythm).
2. **ingest queued sources** — every `DigestSource` row not yet digested is
   condensed with fidelity and pushed through Wallace's three-part test;
   passers become drafts (or publish directly when the source said so).

The heart does the distributing from here: a published brief circulates like
any opportunity — near home first, from afar included.
"""

import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.digest import service
from app.modules.digest.models import DigestSource

log = logging.getLogger("brief.body.digest")


async def digest_sweep(db: AsyncSession) -> dict:
    """One autonomic digestion pass. Returns what happened — for the log."""
    promoted = await service.rotate_daily(db)

    ingested = 0
    sources = (await db.execute(
        select(DigestSource).where(DigestSource.digested_at.is_(None))
        .order_by(DigestSource.created_at.asc()).limit(10)
    )).scalars().all()
    for source in sources:
        await service.ingest(
            db, source_name=source.source_name, source_text=source.source_text,
            source_url=source.source_url, kind=source.kind, topic=source.topic,
            title=source.title, publish=source.publish,
        )
        from datetime import datetime
        source.digested_at = datetime.utcnow()
        ingested += 1

    result = {"rotated": promoted, "ingested": ingested}
    if any(promoted.values()) or ingested:
        log.info("digest: sweep — %s", result)
    return result
