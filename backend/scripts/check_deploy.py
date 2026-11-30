"""Verify a deployment from the outside, using only what it says about itself.

    python scripts/check_deploy.py https://brief-navy-rho.vercel.app
    python scripts/check_deploy.py https://… --photo /static/uploads/<uuid>/<file>.jpg
    python scripts/check_deploy.py https://… --json
    python scripts/check_deploy.py https://… --expect-commit $(git rev-parse --short HEAD)

Run this after setting environment variables and redeploying. It answers the
question the Vercel dashboard cannot: **did the values take effect, and can this
deployment serve a photograph?**

Why it exists. Setting environment variables by name is not the same as setting
them correctly, and Vercel reports the two identically:

  · "a variable with the name `MEDIA_STORE` already exists for the target
    production" is what you get when the *name* is already there. The dashboard
    cannot tell you what it is set to, and a variable created months ago may hold
    `local` — the value that discarded every upload.
  · A change to an environment variable does nothing until a **new deployment**
    is built. Redeploying is not implied by the dashboard's "saved".

So this reads the deployment's own `/api/health`, which reports what the running
process actually resolved (not what the project's settings say it should be), and
grades it. Exit code 0 only if nothing is broken.

Read-only: three GETs, no credentials, nothing written. Safe to run against
production, and safe to run from CI.
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request

PASS = "PASS"
FAIL = "FAIL"
NOTE = "NOTE"

TIMEOUT = 20


# ── the judgement, separated from the network so it can be tested ───────────


def inspect_health(payload: dict, expect_commit: str | None = None) -> list[tuple[str, str, str]]:
    """Grade a `/api/health` body. Returns `(level, title, advice)` rows.

    Every FAIL here is one of the two faults that emptied a shop front: media on
    a disk that does not survive, or a schema behind the code. A NOTE is a real
    observation that does not stop the app serving — usually a value that is
    right today and fragile later.
    """
    rows: list[tuple[str, str, str]] = []
    state = payload.get("schema_state") or {}

    # ── the database is reachable at all ──────────────────────────────────
    if not payload.get("database"):
        rows.append((
            FAIL,
            "the API cannot reach its database",
            payload.get("error")
            or "Check DATABASE_URL on the deployment — percent-encode @ : / # in the password.",
        ))
        return rows  # nothing else can be judged without a database

    rows.append((PASS, "the database answers", ""))

    # ── the schema has what this code reads ───────────────────────────────
    missing = state.get("missing_tables") or []
    drifted = state.get("drifted") or {}
    if missing:
        rows.append((
            FAIL,
            "tables are missing: " + ", ".join(missing),
            "Verify the target DB and restore point. Have the authorised migrator run "
            "`alembic upgrade head`; do not enable DDL on web replicas.",
        ))
    if drifted:
        detail = "; ".join(f"{table}.{', '.join(cols)}" for table, cols in drifted.items())
        rows.append((
            FAIL,
            "tables exist but columns are missing: " + detail,
            "This is the state `create_all` leaves behind — it never adds a column "
            "to an existing table. Run `alembic upgrade head`.",
        ))
    inspected = (state.get("reachable") is True and isinstance(state.get("missing_tables"), list)
                 and isinstance(state.get("drifted"), dict))
    if not inspected or (not missing and not drifted and payload.get("schema") is not True):
        rows.append((FAIL, "schema inspection did not complete", "Check the API logs and runtime DB role before routing traffic."))
    elif not missing and not drifted:
        rows.append((PASS, "every table and column this code reads exists", ""))

    head, current = state.get("head"), state.get("current")
    if inspected and head and current == head:
        rows.append((PASS, f"schema is at {head}", ""))
    elif inspected and expect_commit:
        rows.append((FAIL, "release database is not at the code's migration head",
                     "Review the target and pending revisions with the migration owner before routing traffic."))
    elif inspected and not current and not missing and not drifted:
        # Complete but unstamped is a working database with a debt: the next
        # migration cannot be ordered against a revision nobody recorded.
        rows.append((
            NOTE,
            f"the schema works but is not stamped (current: {current or 'no revision'}, head: {head})",
            "Have the migration owner verify the starting point before applying migrations. "
            "Matching columns do not verify grants, constraints or data changes.",
        ))
    pending = state.get("pending_count") or 0
    if pending and current != head:
        rows.append((
            NOTE,
            f"{pending} migration(s) are not recorded as applied",
            "The app serves, but a deploy that applies them later will change the "
            "schema underneath live traffic. Apply them deliberately.",
        ))

    # ── the photographs ───────────────────────────────────────────────────
    media = payload.get("media_store")
    if payload.get("media_durable"):
        rows.append((PASS, f"photos are stored durably ({media})", ""))
    else:
        rows.append((
            FAIL,
            f"photos are stored on this host's disk ({media}) — every upload will 404 after the next request",
            "Set MEDIA_STORE=db (or S3_BUCKET for object storage) and redeploy. On a "
            "managed host uploads are now refused rather than written somewhere they "
            "will be lost, so this fails loudly instead of quietly.",
        ))

    # ── the values nobody can see in the dashboard ────────────────────────
    if payload.get("production") is False:
        rows.append((
            NOTE,
            f"ENVIRONMENT is {payload.get('environment')!r}, not 'production'",
            "Two things follow: the startup guard that refuses the shipped SECRET_KEY "
            "never runs, and `is_production` is False. Media is safe anyway on a "
            "managed host, but set ENVIRONMENT=production and a private SECRET_KEY.",
        ))
    elif payload.get("production") is True:
        rows.append((PASS, "ENVIRONMENT=production, so the published-secret guard is armed", ""))

    # ── who is answering, and which build is it ─────────────────────────────
    rows.append(_build_row(payload, expect_commit))

    return rows


def _build_row(payload: dict, expect_commit: str | None) -> tuple[str, str, str]:
    """Name the platform and the commit behind this URL.

    Two hosts can serve one repository. The one whose dashboard is green is not
    necessarily the one a vendor opens, and a deployment that stopped running
    in October still answers `/api/health` with `200` and `status: ok` if it is
    the one being asked. Without the commit there is no way to tell which of two
    green URLs is the release — which is exactly how a two-week-old build sat
    behind passing previews.
    """
    commit = str(payload.get("commit") or "unknown").strip()
    host = str(payload.get("host") or "unknown").strip()
    short = commit[:7]

    if expect_commit:
        expected = expect_commit.strip()
        matches = bool(commit) and commit != "unknown" and (
            commit.startswith(expected) or expected.startswith(commit)
        )
        if not matches and commit == "unknown":
            return (
                FAIL,
                "this deployment does not report the commit it was built from",
                "The build did not pass build metadata (Railway and Vercel set it "
                "themselves; a Docker build needs --build-arg COMMIT_SHA=$(git rev-parse "
                "HEAD)). Without it an old deployment is indistinguishable from a new one.",
            )
        if not matches:
            return (
                FAIL,
                f"this is a different build: serving {short} on {host}, expected {expected[:7]}",
                "The URL you checked is not the deployment you just shipped. Check which "
                "host actually serves this app before trusting any other result here — "
                "two hosts, one repository, and only one of them is the live URL.",
            )
        return (PASS, f"the build that answers is {short} on {host}", "")

    if commit == "unknown":
        return (
            NOTE,
            f"the deployment does not report its commit (host: {host})",
            "Pass build metadata so an old build can be told from a new one: "
            "--expect-commit $(git rev-parse --short HEAD).",
        )
    return (PASS, f"answering build {short} on {host}", "")


def verdict(payload: dict, photo: dict | None = None,
            expect_commit: str | None = None) -> tuple[bool, list[tuple[str, str, str]]]:
    """All findings, plus whether the deployment passes.

    A photo check that was asked for and did not happen is a failure: silence is
    how "the picture is missing" became a mystery in the first place.
    """
    rows = inspect_health(payload, expect_commit)
    if photo is not None:
        if photo.get("ok"):
            rows.append((PASS, f"the photo at {photo['path']} is served ({photo['content_type']}, {photo['bytes']} bytes)", ""))
        else:
            rows.append((
                FAIL,
                f"the photo at {photo['path']} is not served ({photo.get('status') or photo.get('error')})",
                "If this key was uploaded before MEDIA_STORE=db, its bytes were written "
                "to a disk that is gone and cannot be recovered — re-upload it. A key "
                "uploaded now and still 404ing means the store is still the disk: "
                "check MEDIA_STORE and that a new deployment was built.",
            ))
    return all(level != FAIL for level, _, _ in rows), rows


# ── the network ────────────────────────────────────────────────────────────


def _get(url: str) -> tuple[int, bytes, str]:
    request = urllib.request.Request(url, headers={"Accept": "application/json,image/*"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return response.status, response.read(), response.headers.get("content-type", "")
    except urllib.error.HTTPError as exc:  # a 503 is an answer, not a transport failure
        return exc.code, exc.read(), exc.headers.get("content-type", "")


class HealthResponseError(ValueError):
    """The host answered, but not with the application's health report."""


def fetch_health(base: str) -> tuple[dict, int]:
    status, body, _ = _get(f"{base.rstrip('/')}/api/health")
    if status in (502, 504):
        raise HealthResponseError(f"HTTP {status}: the gateway did not get a usable upstream response. "
                                  "Check the service logs, restart/exit reason, and memory at the request time.")
    try:
        payload = json.loads(body)
    except (UnicodeError, ValueError):
        payload = None
    if not isinstance(payload, dict) or "database" not in payload:
        raise HealthResponseError(f"HTTP {status}: this URL answered, but did not return the app's health report.")
    return payload, status


def fetch_photo(base: str, path: str) -> dict:
    url = f"{base.rstrip('/')}{path}"
    try:
        status, body, content_type = _get(url)
    except Exception as exc:  # noqa: BLE001 — a transport failure is a finding
        return {"ok": False, "path": path, "error": f"{type(exc).__name__}: {exc}"}
    ok = status == 200 and content_type.startswith("image/")
    return {
        "ok": ok,
        "path": path,
        "status": status,
        "bytes": len(body),
        "content_type": content_type,
        "error": None if ok else "not an image" if status == 200 else None,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify a Brief deployment from the outside.")
    parser.add_argument("base", help="e.g. https://brief-navy-rho.vercel.app")
    parser.add_argument("--photo", help="a /static/uploads/… URL to fetch and grade")
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    parser.add_argument(
        "--expect-commit",
        help="the commit this URL must be serving, e.g. $(git rev-parse --short HEAD). "
             "Answers 'which host is actually live?' — the other one fails.",
    )
    args = parser.parse_args(argv)

    try:
        payload, status = fetch_health(args.base)
    except HealthResponseError as exc:
        print(f"FAIL  {exc}")
        return 1
    except Exception as exc:  # noqa: BLE001
        print(f"FAIL  could not read {args.base}/api/health — {type(exc).__name__}: {exc}")
        print("      The host is unreachable from here, or the deployment does not exist.")
        return 1

    photo = fetch_photo(args.base, args.photo) if args.photo else None
    ok, rows = verdict(payload, photo, args.expect_commit)
    if status != 200:
        rows.insert(0, (FAIL, f"health returned HTTP {status}", "Do not route a new deployment yet."))
        ok = False

    if args.json:
        print(json.dumps({"base": args.base, "http_status": status, "ok": ok,
                          "findings": [{"level": l, "title": t, "advice": a} for l, t, a in rows],
                          "health": payload, "photo": photo}, indent=2))
    else:
        print(f"\n{args.base}  (HTTP {status})\n")
        for level, title, advice in rows:
            print(f"  {level:<4} {title}")
            if advice:
                print(f"        → {advice}")
        passed = sum(1 for level, _, _ in rows if level == PASS)
        print(f"\n  {passed} passed, {sum(1 for l, _, _ in rows if l == FAIL)} failed, "
              f"{sum(1 for l, _, _ in rows if l == NOTE)} to note")
        print("\n  READY.\n" if ok else "\n  NOT READY — fix the FAIL lines above, then redeploy and run this again.\n")

    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
