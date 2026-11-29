from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings

# Timeouts are deliberate, not decorative. A database that *refuses* a connection
# fails fast, but one that accepts and then stops answering will hold a request
# open forever unless the driver is told to give up (a drill on 2026-10-25 hung
# until the client disconnected). Ten seconds to connect, thirty to answer, and
# a bounded wait for a pool slot keep a dead database a 503 instead of a hang.
_ENGINE_TIMEOUTS = (
    {}
    if settings.DATABASE_URL.startswith("sqlite")
    else {
        "connect_args": {"timeout": 10, "command_timeout": 30},
        "pool_timeout": 10,
    }
)



def _pool_options() -> dict:
    """Pool sizing for the active database. SQLite has no pool to size."""
    if settings.DATABASE_URL.startswith("sqlite"):
        return {}
    return {"pool_size": settings.DB_POOL_SIZE, "max_overflow": settings.DB_MAX_OVERFLOW}


engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.DEBUG,
    hide_parameters=True,  # DB errors must not echo member data, sealed tokens or grant material
    pool_pre_ping=True,
    **_ENGINE_TIMEOUTS,
    **_pool_options(),
)
async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with async_session() as session:
        try:
            yield session
        finally:
            await session.close()


async def init_db():
    """Dev convenience. Production applies `alembic upgrade head` instead."""
    # Import the models so every table is registered on Base.metadata.
    import app.models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    # ORM cannot express the append-only guard on custody_ledger; install it
    # here (dev) and in alembic 0006 (production) so both paths match.
    from app.db_triggers import ensure_guardrails

    async with engine.begin() as conn:
        await ensure_guardrails(conn)

    # The map's bounding-box indexes (alembic 0011 in production). Without them
    # every pan is a sequential scan of the whole directory.
    from app.map_indexes import ensure_map_indexes

    async with engine.begin() as conn:
        await ensure_map_indexes(conn)
