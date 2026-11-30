# Railway: distinguish a 502 from a missing feature

## At the phone

- **Railway “Application failed to respond” (502):** the gateway did not receive a usable response from the service. This is not the sign-in screen, a missing menu item or evidence of a failed migration. Save the request ID and time (including time zone). Clearing phone data or making another account is not a fix.
- **Wasta sign-in:** the web app answered. Use the existing account, then **Profile** (`/you`) → **Creator Hub** (`/creator-hub`, publish a rate card), **Brand Campaigns** (`/campaigns`, hire), or **GrabHub** (`/grabhub`, reward a paid referral). In the original feature release these links were below the capabilities and work photos. In the visibility patch, **Home → Quick actions** opens each workspace and **Create → Business publishing** links directly to the editors. Profile groups them just below the identity card. No provider connection or selling capability is required. Only published `/rate-card/:handle` and active `/grabhub/r/:code` shares are public in these workflows.

## At the Railway service — read first, don't rerun migrations

1. In **Brief → production**, match the phone's request ID/time in HTTP logs to its deployment. Check the **deploy/runtime logs after the last Alembic line**, through the failed request. Look for `Application startup complete`, `Uvicorn running ...`, a traceback, exit code or restart. Compare memory/CPU around that time. “Active” and an `INFO Running upgrade ...` line are not proof of either a crash or a successful request.
2. Check **Deployment Details** for the exact source commit, root directory, Dockerfile, effective start/pre-deploy commands and listening/target port. The combined image builds from the repository root, not `backend/` alone. A healthy deployment on a different domain is not evidence about this one. Share only redacted log lines: no connection strings, tokens, cookies, OAuth queries or member data.
3. Read `/api/health` **on the failing origin**. If that too returns a gateway error, use Railway logs/metrics; there is no DB verdict in a gateway response. If it returns app JSON with a 503, inspect `database`, `schema_state.reachable`, `current`, `head`, `missing_tables` and `drifted`. If it returns 200, record the time and `commit`; `unknown` cannot verify a SHA. A good response later does not explain an earlier 502.

## Combined web release contract (this patch)

- **Schema changes are not a web startup task.** Before a release that needs them, the designated migration owner uses the [migration-first checklist](../creator-services-release.md#migration-first-rollout) with separate credentials, a restore point and staging rehearsal. There is no new migration in this patch. Do not rerun `0091` merely because it was the last visible log. Never use `alembic stamp` or widen the runtime role to force a green check.
- `railway.json` starts `sh ./entrypoint.sh web` in the root image's `/app/backend`. It serves on `0.0.0.0:$PORT` with both migration switches and `AUTO_CREATE_TABLES` off. **No migration pre-deploy command on the serving service:** Railway pre-deploy uses that service's environment. Confirm dashboard settings too. Keep migration credentials off all web/worker services; on other serving hosts explicitly disable the boot switches. Standalone Docker/Compose with no command retains wait → migrate (unless opted out) → serve.
- Railway checks `GET /api/health/ready` **before routing the new deployment**. Require `200 {"status":"ready"}`. A 503 distinguishes a missing web bundle, unreadable schema, or mismatched revision/critical objects. `/api/health` remains the diagnostic for API-only and development hosts. Neither probe verifies account isolation or signs off provider integrations.
- Verify the **intended build** on the actual origin, not just a green build badge. From the repo, this command is read-only:

  ```sh
  python backend/scripts/check_deploy.py "$PUBLIC_APP_ORIGIN" --expect-commit "$RELEASE_SHA"
  ```

  In staging also check a signed-out share on a phone, sign in to the three member routes, and finish the booking and sale/refund journeys with test accounts. Don't run account-creating browser smoke scripts against production. If a release is unhealthy, keep/restore a **schema-compatible** serving build or fix forward; don't downgrade a populated bookings or referrals database to recover the website.

**Local verification of this patch (not a production recovery claim):** on disposable Postgres the separate migration job moved `0087` to `0091`; a non-owner login without schema CREATE rights passed readiness. The web command started without running Alembic. 121 focused backend tests and 93 frontend tests passed, as did changed-JS lint and the production frontend build. Chromium on the built app exercised mobile Profile → GrabHub, sale and refund, creator invitation → confirmed booking, and a new member's Join → Skip return to the original publish link. A simulated missing public-route chunk recovered on Reload. Production checks were anonymous reads only.
