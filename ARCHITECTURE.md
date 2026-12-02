# Architecture

## Current system

```text
Browser
  ├─ index.html: dashboard, demo profiles, chart, chat UI, image preview
  └─ same-origin JSON requests (opaque HttpOnly session cookie)
       └─ Vercel Node.js functions
            ├─ /api/auth/*: farmer registration, login, logout, current session
            ├─ /api/farms, /api/farm-members, /api/admin/user-role
            ├─ /api/devices, /api/telemetry, /api/alerts
            ├─ /api/assistant, /api/diagnose ─ Gemini (requires session + explicit opt-in)
            ├─ /api/market ─ Kalimati official daily-price endpoint
            ├─ /api/weather, /api/elevation ─ Open-Meteo fixed Nepal locations
            ├─ planning endpoints ─ stateless irrigation/yield calculators
            └─ server/db.js + pg pool ─ PostgreSQL
                 ├─ migrations/001_core.sql
                 └─ migrations/002_api_user_rate_limits.sql
```

The app remains a static-first project with serverless persistence. Browser code cannot set or read `GEMINI_API_KEY` or device bearer secrets. The server sends the Gemini key in the `x-goog-api-key` request header, never in the URL. AI routes require an active session and `AI_PUBLIC_ENABLED=true`; they return an explicit configuration error if either is missing.

## Request flow

1. The browser sends a JSON request to a same-origin API function. Cookie-authenticated routes reject cross-origin requests; no CORS access is granted.
2. The function checks the method, request origin, approximate body size, a process-local IP guard, and schema.
3. Image requests additionally require JPEG, PNG, or WebP MIME and matching magic bytes, valid base64, and at most 3 MiB. Images are not written to disk or database.
4. AI routes resolve a server-side session from a SHA-256 token hash, require an active user, and atomically consume that account's PostgreSQL quota before sending a bounded prompt to Gemini.
5. The function sends the prompt with a server-only key, a 20-second timeout, and no search grounding or user-controlled upstream URL.
6. The function returns text plus a disclaimer. Errors do not return pre-written diagnoses or agronomy prescriptions.

The market, weather, and elevation handlers use fixed provider URLs, reject upstream redirects, enforce an eight-second timeout, and validate response shapes before returning data. A small per-process five-minute cache reduces repeated fetches; it is not durable. Market rows include the upstream market-date label, provider URL, and retrieval timestamp. Weather results use representative towns rather than farmer-entered coordinates. Terrain output is an Open-Meteo regional elevation grid shown as a local 2D shaded relief; it is not a farm boundary or survey.

Planning handlers accept bounded same-origin JSON only. Irrigation volume is derived from operator-supplied moisture, crop-stage target, root-zone available water, effective rain, area, delivery efficiency, and water availability. Yield calculations scale user-supplied lower/expected/upper yield estimates. Neither handler provides a locally calibrated agronomy model or sends hardware commands.

Farm and sensor APIs require a session. Public registration always creates a farmer account. Farm memberships scope access for owners, agronomists, and viewers; administrators are global and their role is only available after an explicit database bootstrap or admin-authorized role change. Device enrollment returns a random bearer token once and stores only its SHA-256 hash. Telemetry ingestion maps that token to a device and farm, validates measurements and timestamps, deduplicates sample IDs, and stores a sample plus readings atomically. History queries are farm-scoped and bounded to 90 days/500 rows. Stale/never-reporting alerts are computed from last telemetry and are not an external notification service.

## Runtime and dependencies

- Node.js 20+ (native `fetch`, `AbortController`, and `node:test`).
- `pg` for PostgreSQL access. The shared serverless pool is capped at two connections per instance; use a provider connection pooler for production runtime traffic.
- Tailwind CSS is compiled into a local static stylesheet with a locked npm development dependency. Lucide, Chart.js, and Google Fonts still use third-party CDNs; the JavaScript library URLs are pinned, but no subresource integrity hashes are configured.
- `vercel.json` supplies security headers. The current inline app script, event handlers, and a few inline styles require permissive inline CSP directives; move code into built assets before tightening CSP. Its CSP also retains the old Tailwind CDN allowlist.

## Data and persistence

`server/db.js` validates a PostgreSQL URL and exposes parameterized queries plus transaction handling. `npm run db:migrate` applies ordered SQL files once and records versions in `schema_migrations`; use a direct migration URL if the runtime URL is transaction-pooled. Migrations are not run from request handlers or during every deployment build.

Passwords are stored as salted scrypt hashes. Session cookies contain 256-bit opaque tokens; only token hashes are persisted, with seven-day expiry and server-side revocation. Registration cannot choose a role. Agronomist/admin role assignment is auditable; the last active admin cannot be demoted through the API. Farm/device operations and membership checks are tenant-scoped in parameterized database queries.

PostgreSQL persists users, sessions, farms, memberships, registered sensor devices, telemetry samples/readings, and relevant audit events when configured. Demo soil profiles remain browser constants and are explicitly illustrative; the telemetry API is not connected to the demo chart. No price history is retained. Chat history exists only in page memory. The API does not log prompts, image bodies, passwords, session tokens, or device bearer tokens. Images and prompts are forwarded to Google Gemini only when enabled and authenticated; review provider terms before use.

## Trust boundaries and known limitations

- Account email addresses are not verified; email recovery, MFA, and farm/device management UI are not implemented. Use this account system only in a protected pilot until those controls are added.
- `AI_PUBLIC_ENABLED` is an explicit opt-in in addition to authentication and a PostgreSQL-backed per-account minute quota; it is not a provider spend budget. Open signup and unverified accounts still make that quota insufficient for unrestricted paid AI.
- The AI account quota is shared across instances; its IP guard and non-AI endpoint limits use an in-memory map and proxy IP header, so those guards remain instance-local and best-effort.
- Same-origin checks and SameSite cookies mitigate cross-site browser requests; they do not replace identity verification, distributed IP/device quotas, or a full CSRF threat review.
- Device tokens are long-lived until revoked; rotation/reissue, per-device usage quotas, LoRaWAN signed-webhook verification, calibration metadata, and a telemetry retention policy are not implemented.
- Sensor readings are not pushed to the dashboard. The `soil_moisture_pct` sensor metric has no calibration basis stored and must not be passed to the irrigation planner without conversion to plant-available root-zone water fraction.
- No price history, device acknowledgement, or actuator API is implemented.
- The illustrative Mid-Hills values are not measured Kavre/Kaski data. The elevation endpoint returns a regional sample, not georeferenced farm parcels; only the 2D shaded relief is enabled.
- Provider behavior is covered with fixtures, but live source availability and current upstream schemas could not be verified from the development environment. The endpoints return explicit unavailable errors rather than sample values.

## Future production boundary

Before a production farmer or sensor pilot, configure a managed PostgreSQL service and run migrations, add email verification/password recovery/MFA, distributed IP/device quotas and provider spend monitoring, define data retention/backups, validate the LoRaWAN adapter, add browser/end-to-end and live database integration tests, and connect only calibrated readings to farm UI. Hardware actuation must remain a separate authenticated capability with explicit operator confirmation, safety interlocks, device acknowledgements, and a fail-safe timeout.
