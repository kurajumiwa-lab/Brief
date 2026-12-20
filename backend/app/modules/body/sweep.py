"""
The autonomic sweep: the body's own upkeep, on a timer.

Two reflexes run while nobody watches — the heart beats (opportunity
circulation) and the lymph drains (quality findings). Same contract as every
other sweep in this app: a loop, a quiet interval, and errors that never kill
the loop, because one bad scan is not a reason for the body to stop.
"""

import asyncio
import logging

from app.modules.body import digest, heart, lymph

log = logging.getLogger("brief.body.sweep")

BEAT_INTERVAL_SECONDS = 900  # a resting heart: four beats an hour


async def scheduler_loop(session_factory, interval: int = BEAT_INTERVAL_SECONDS) -> None:
    log.info("body: autonomic sweep started (every %ss)", interval)
    while True:
        try:
            async with session_factory() as db:
                await digest.digest_sweep(db)
                await heart.beat(db)
                await lymph.drain(db)
                await db.commit()
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("body: sweep failed (will retry)")
            try:
                async with session_factory() as db:
                    await db.rollback()
            except Exception:
                pass
        await asyncio.sleep(interval)
