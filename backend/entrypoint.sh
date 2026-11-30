#!/bin/sh
set -eu

# railway.json selects web. An authorised release job applies migrations with
# its own credentials; neither its wait/lock nor its DDL belongs on a replica.
# No arguments keeps Docker/Compose's standalone wait → migrate → serve flow.
case "${1:-start}" in
  web)
    export RUN_MIGRATIONS=false RUN_MIGRATIONS_ON_BOOT=false AUTO_CREATE_TABLES=false
    echo '[web] serving only; schema changes belong to the release job'
    ;;
  start)
    python -m app.wait_for_db
    if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
      alembic upgrade head
      # Alembic succeeded. Do not acquire a second migration lock in lifespan.
      export RUN_MIGRATIONS_ON_BOOT=false AUTO_CREATE_TABLES=false
    fi
    ;;
  *) echo 'usage: entrypoint.sh [start|web]' >&2; exit 2 ;;
esac

echo "[web] starting Uvicorn on 0.0.0.0:${PORT:-8000}"
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips="*" ${UVICORN_EXTRA:-}
