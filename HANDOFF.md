# Hand-off to the dev team

Branch `claude/front-door-router-finish`, built on `main` (which already holds the theequation.agency config from PR #8). Nothing merged, nothing deployed.

## What changed on this branch
- `POST /api/book` is throttled per IP through the `BOOK_LIMITER` binding (5 a minute). A throttle is logged as a `rate_limit` incident. No binding means no throttle, and a broken limiter never blocks a booking.
- Opt-in booking retention: with `BOOKING_RETENTION_DAYS` set, the daily cron clears names, emails and notes on older bookings.
- The root `wrangler.toml` now has the daily cron trigger, so log retention actually runs for forks (before, only the theequation.agency config had one).
- `npm audit fix`: 0 vulnerabilities left (was 1 critical, 1 high and several moderate, all in tooling and the MCP SDK's dependencies). Lockfile only.
- Tests: 80 pass (4 new). `npm run build:check` bundles both Workers.

## To deploy theequation.agency (steps are in `deploy/theequation.agency/wrangler.toml`)
| Item | Status |
|---|---|
| D1 `theequation-agency-front-door` | create it and paste the id (`REPLACE_WITH_ID_FROM_WRANGLER_D1_CREATE`) |
| Migrations + `deploy/theequation.agency/seed.sql` | apply remotely |
| `ADMIN_TOKEN` | `wrangler secret put` |
| Route `theequation.agency/*` | already in the config; adding it puts the Worker in front of the live site |
| Booking | goes to the Cal.com link in `BOOKING_URL`, so `/api/book` is off there |

## Open decisions (Victor)
- Whether to put this in front of theequation.agency at all, and when.
- How long to keep booking names and emails (`BOOKING_RETENTION_DAYS`), only relevant if `/api/book` is used instead of Cal.com.
- Whether to deploy the MCP server (no `MCP_SERVER_URL` yet).

## Old branches (not deleted)
- `claude/dependency-security-fixes`, `claude/new-session-kmu1a8`: older than `main`; their useful changes are already on `main` or superseded by this branch's `npm audit fix`. Safe to delete after review.
- `claude/safe-for-theequation-agency`: merged as PR #8.

The repo is public and MIT licensed, so nothing private should go in it.
