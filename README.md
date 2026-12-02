# AgriMind NEPAL AI v11.0

AgriMind is a partially bilingual precision-agriculture prototype for Nepal. It provides server-side Gemini endpoints (disabled by default), source-attributed market/weather/elevation adapters, transparent planning calculators, and a PostgreSQL-backed account/farm/device/telemetry API. It is **not yet a production farm-monitoring or autonomous-control system**: no database is configured here, no LoRaWAN network server or expert escalation queue is connected, and pumps/valves cannot be controlled.

## Visual preview

```text
┌ AgriMind NEPAL AI v11.0 ─ [area forecast] ─ [EN/नेपाली] ─ [theme] ┐
│ DEMO SOIL / SENSOR DATA — NOT LIVE                               │
├ Illustrative soil cards ─ forecast when a source is reachable      ┤
├ AI image review + assistant │ Kalimati prices when validated        │
├ Irrigation estimate + user-supplied yield scenario                  ┤
└ Kavre / Kaski elevation model → 2D shaded relief                   ┘
```

Soil cards and the moisture chart remain illustrative, not measurements. Weather and market panels call fixed external sources through same-origin endpoints and show data only when provider responses pass validation. Forecasts represent selected towns, not a farmer's field. The terrain panel draws a 2D elevation sample; it is not a surveyed parcel map.

## Current features

- Responsive dashboard with Terai, Mid-Hills, and High-Himalaya **illustrative** profiles.
- English/Nepali toggle, light/dark theme toggle, visible keyboard focus, skip link, and reduced-motion styles.
- Tailwind CSS is compiled locally; Lucide, Chart.js, and fonts remain external CDN resources.
- Image review and chat routed through serverless API functions; Gemini credentials are read only on the server.
- PostgreSQL migrations, farmer registration, scrypt password hashes, opaque revocable server-side sessions, and HttpOnly/SameSite cookies. Public registration can create farmer accounts only; administrator role provisioning is explicit.
- Farm ownership and membership-scoped access for farmers and agronomists; administrator role changes are audited and the last active administrator cannot be demoted.
- Sensor-device registration with one-time bearer credentials (only token hashes persist), device revocation, schema/range-checked telemetry ingestion, idempotent sample IDs, bounded history queries, and computed stale/no-reading alerts.
- AI routes require an authenticated account as well as `GEMINI_API_KEY` and `AI_PUBLIC_ENABLED=true`.
- JPEG/PNG/WebP checks in the browser and server, a 3 MB limit, request validation, same-origin checks, PostgreSQL-backed per-account AI quotas, a best-effort per-instance IP guard, and explicit unavailable/error responses.
- Demo irrigation control only changes local sample state; it never sends a hardware command.
- Official Kalimati daily-price adapter (`/api/market`) validates the source date and price rows, attributes the official source, and withholds prices if the feed is unavailable or unrecognized. It is latest-day only; durable price history is not implemented.
- Open-Meteo weather (`/api/weather`) and elevation (`/api/elevation`) adapters are limited to representative Nepal locations and fixed terrain sites. Responses include source and retrieval time; no arbitrary upstream URL is accepted.
- Irrigation planner estimates volume only from operator-supplied soil, crop-stage target, rain, area, efficiency, and water inputs. It has no actuation path.
- Yield scenario calculator scales user-supplied low/expected/high per-hectare estimates; it does not invent a yield uplift or claim an independently validated forecast.
- Kavre/Kaski elevation samples render as 2D shaded relief; no 3D renderer is enabled in the page.
- API security headers plus Node built-in source and handler tests.

## Not implemented yet

- Email verification, password recovery, MFA, full farmer/device management UI, LoRaWAN network-server integration, alert delivery, or real-time dashboard telemetry.
- A configured production database, backups, retention policy, distributed IP/device quotas, or provider spend budgets. The telemetry API is implemented but not connected to the demo chart.
- Local farmer market comparison, crop-price history, an independently validated yield model, or expert escalation workflow.
- Physical irrigation scheduling, safety interlocks, device acknowledgements, or pump/valve control.
- 3D terrain, georeferenced farm boundaries, or parcel-level elevation. Regional samples are not surveyed maps.
- Complete translation of every label/message, automated accessibility/mobile testing, and a fully self-hosted production asset build. Lucide, Chart.js, and fonts still load from third-party CDNs.

See [PROJECT_AUDIT.md](PROJECT_AUDIT.md), [ARCHITECTURE.md](ARCHITECTURE.md), [API documentation](docs/API.md), and the [Nepal agriculture roadmap](docs/NEPAL_AGRICULTURE_ROADMAP.md) for priorities and limitations.

## Requirements and local setup

- Node.js 20 or newer
- npm
- Vercel CLI for local serverless-function testing (`npx vercel dev`)
- PostgreSQL for persistent account, farm, device, and telemetry APIs

Install and run checks:

```sh
npm ci
npm run build
npm test
```

For a static-only preview, run `python3 -m http.server 8000` and open `http://localhost:8000`. Static-only preview does not run `/api/*`; AI, provider, and planning requests will fail clearly. To run the serverless functions locally, copy `.env.example` to `.env.local` and use `npx vercel dev`.

Set `DATABASE_URL` in the server environment for runtime access. Set `DATABASE_MIGRATION_URL` in the shell that runs migrations; it is optional if `DATABASE_URL` is already available there, and should be a direct (non-transaction-pooled) connection. `.env.local` is read by Vercel development tooling but is not automatically loaded by the `npm run db:migrate` script. Apply migrations once with `npm run db:migrate`; do not run migrations at function startup. Without a configured database, persistent endpoints fail closed with `503 DATABASE_NOT_CONFIGURED`.

New signups always receive the farmer role. To bootstrap the first administrator, register that account, then use an authorized database session to update that account's `users.role` to `admin`; afterward, administrators can assign `farmer` and `agronomist` roles through `POST /api/admin/user-role`. There is no email verification or password-recovery flow yet.

The AI endpoints are closed by default. To opt in for a **protected development/pilot environment**, configure these server-side variables:

```text
GEMINI_API_KEY=<secret from Google AI Studio>
GEMINI_MODEL=gemini-2.5-flash
AI_PUBLIC_ENABLED=true
```

`GEMINI_API_KEY` must only be stored in Vercel/server environment settings or an ignored local `.env.local` file. Do not put it in HTML, browser JavaScript, GitHub variables exposed to client builds, or commit it. AI requests require a signed-in account and a PostgreSQL-backed per-account minute quota, with a process-local IP guard. Signup is open and there is no provider spend budget; do not enable paid AI access on an unrestricted public deployment until identity verification and abuse/spend controls are reviewed.

## API

The available endpoints and schemas are documented in [docs/API.md](docs/API.md):

- `POST /api/assistant` — bounded English/Nepali text question.
- `POST /api/diagnose` — bounded, signature-checked crop image review.
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/session` — farmer account and session lifecycle.
- `GET/POST /api/farms`, `POST /api/farm-members`, `POST /api/admin/user-role` — farm registration, membership, and administrator role management.
- `GET/POST/DELETE /api/devices`, `POST/GET /api/telemetry`, `GET /api/alerts` — sensor enrollment, authenticated ingestion, history, and computed stale-device alerts.
- `GET /api/market`, `GET /api/weather`, and `GET /api/elevation` — validated provider adapters.
- `POST /api/irrigation-plan` and `POST /api/yield-scenario` — transparent calculators with no hardware path.

Cookie-authenticated browser endpoints require same-origin requests; sensor ingestion uses a provisioned bearer token over HTTPS. AI output is informational and may be incorrect; it is not a confirmed diagnosis, pesticide prescription, or hardware command. See the [API reference](docs/API.md) for source and input details.

## Architecture and deployment

The current app is a static HTML dashboard plus Vercel Node.js functions and a PostgreSQL persistence layer. The API validates input, scopes farm data through memberships, keeps Gemini/device credentials server-side, and fails closed unless configured. See [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Data handling and safety

- If PostgreSQL is configured, account data, farms, memberships, device-token hashes, telemetry, and audit events are persisted. This prototype does not persist uploaded images or chat; image bytes are forwarded to Google Gemini when AI is enabled. Review Google’s data-handling terms before use; do not upload sensitive or personally identifying images.
- Demo readings, temperatures, altitude values, and chart points are illustrative, not sensor observations or forecasts.
- Market/weather/elevation adapters have unit coverage, but live provider access was not verifiable from the development environment. The endpoints fail closed; verify source availability and response shape after deployment.
- Weather represents a selected town, not an on-farm measurement. Open-Meteo elevation samples are approximate and not plot surveys.
- The irrigation calculator uses values supplied by the user; crop-stage targets and soil-water capacity are not provided by a locally calibrated agronomy model.
- The yield calculator scales user-supplied data and is not an independent crop forecast.
- Verify consequential agronomy decisions with a local agriculture expert and product label.
- No command reaches a pump, valve, drone, or sensor from this dashboard.
- Account email addresses are not verified; password recovery/MFA are not implemented. Do not rely on email ownership or use this as a production identity system.
- Non-AI rate limits are best-effort per serverless instance; AI per-account minute quotas are shared through PostgreSQL, but there are no distributed IP/device limits or provider spend budgets. Telemetry has no retention/housekeeping policy or LoRaWAN webhook verification.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Tests and source checks run with the commands above. GitHub Actions runs tests, build checks, and dependency auditing on pushes and pull requests.

## License

MIT. Copyright © 2026 Niraj Mallik @hub. See [LICENSE](LICENSE).
