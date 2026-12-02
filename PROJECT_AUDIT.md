# AgriMind NEPAL AI — Project Audit

**Audit date:** 2026-12-02  
**Repository baseline:** `main` at `597e7da` (`Add files via upload`)

## Scope and baseline

At the audit baseline, the complete tracked working tree contained two files:

- `AgriMind — Autonomous Agriculture (2).html` — a 902-line, self-contained dashboard.
- `LICENSE` — MIT license, copyright 2026 Niraj Mallik.

There is no package manifest, server, database, API, test suite, CI workflow, deployment configuration, or project documentation. The page loads Tailwind CSS, Lucide, Chart.js, and Google Fonts from third-party CDNs at runtime. No external API or hardware integration is configured in the repository.

## Findings

| Priority | Finding | Evidence and impact |
| --- | --- | --- |
| **P0** | Gemini requests are made directly from browser JavaScript. | The client has an empty `apiKey` at line 400 and builds a Google Generative Language URL with a `key` query parameter at line 696. Supplying a real key here would expose it to every browser user; as committed, the integration cannot authenticate. |
| **P0** | Sample market data is presented as live Kalimati pricing. | Hard-coded prices and trends appear for all three regions at lines 420–469. `refreshMarketPrices()` changes them randomly and reports a successful market sync at lines 621–628. There is no verified market feed or source/date metadata. |
| **P0** | Demo telemetry and hardware status are represented as live/active. | Initial sensor readings, an “ACTIVE” node, and an “Auto-Pilot ON” queue are presented at lines 134–182 and 369; the chart contains fixed example data and a “+38% Yield” claim at lines 352–361 and 651. No sensors, yield model, or devices are connected. |
| **P0** | Irrigation control implies real actuation without a device integration or confirmation. | `triggerIrrigationCycle()` increases displayed moisture and says valves opened at lines 612–619. It only changes browser state, but the UI does not disclose that. |
| **P0** | AI outage paths return actionable, unverified agronomy claims. | Image and sample-scan failures return specific treatment recipes at lines 767 and 792; chat failure asserts a moisture target and subsidy range at line 825. These are not verified against crop, stage, diagnosis, local guidance, or a source. No confidence limits or human escalation are shown. |
| **P1** | Image uploads are not validated before preview/encoding. | The input accepts `image/*`; `handleCropImageUpload()` reads the entire file into memory without checking size or supported format at lines 228 and 719–735. There is no server-side upload endpoint. |
| **P1** | No backend security or persistence boundary exists. | There is no authentication, role authorization, input/rate limiting, database, structured logging, or persistent telemetry. AI access and all displayed state are client-side. |
| **P1** | Remote frontend dependencies are unpinned and required for rendering. | Tailwind is loaded from its CDN, Lucide uses `@latest`, and Chart.js is loaded from jsDelivr. A CDN outage or supply-chain change can break or alter the page. |
| **P2** | The interface is only partially localized and has no explicit accessibility/reduced-motion treatment. | The language toggle updates `[data-i18n]` strings only (lines 529–540); many controls, messages, labels, and dynamic content remain English. There is no `prefers-reduced-motion` treatment or skip link. |
| **P2** | Requested platform capabilities are absent. | There is no 3D terrain, verified weather/market integration, sensor registration/ingestion, history store, irrigation schedule/interlock/audit log, yield model with uncertainty, authentication UI, or expert escalation channel. |

## Prioritized remediation

1. **Stop misleading or unsafe behavior:** remove fabricated “live” market/sensor/device/yield claims; label any retained sample values as demo-only; never simulate an actuator as a real command; remove advice-shaped offline fallbacks.
2. **Move AI access server-side:** use server endpoints and environment-only credentials; validate requests and images; return explicit unavailable/error states; require model responses to communicate uncertainty and escalation.
3. **Establish a deployable quality baseline:** add API and UI tests, CI, environment/deployment/API/security documentation, and conservative security headers.
4. **Build real integrations incrementally:** add a durable database and authentication/roles before persistent farmer/device operations; connect official market/weather sources only after verifying availability and provenance; add authenticated hardware control only with explicit operator confirmation and device acknowledgement.
5. **Improve the field experience:** complete bilingual localization, keyboard/screen-reader behavior, reduced-motion support, low-bandwidth rendering, and an accessible terrain view before adding an optional 3D layer.

## Audit status

This is a prototype, not a production-ready agricultural service.

### First remediation pass

- **Resolved:** Gemini requests now go through `/api/assistant` and `/api/diagnose`; no API key or direct Gemini URL remains in browser code. Both routes require an active account session, server-side configuration, and explicit `AI_PUBLIC_ENABLED=true`.
- **Resolved:** fabricated market values/random refresh, fictional yield uplift, simulated active hardware, and advice-shaped AI outage fallbacks were removed. The dashboard identifies sample sensor values and the irrigation interaction as demo-only.
- **Resolved:** image requests have client/server size/type checks and server-side file-signature checks. API input, request origin, body size, and caching are guarded. AI has a PostgreSQL-backed per-account minute quota plus a process-local IP guard; other routes retain best-effort local limits.
- **Partially resolved:** the UI has account registration/sign-in/sign-out, a theme toggle, reduced-motion styles, skip link, focus styles, and live status regions. Translation remains partial; responsive layout was browser-smoke-checked at 320, 390, and 1440 CSS pixels, but keyboard/screen-reader accessibility and broader device compatibility have not been independently audited.
- **Partially implemented:** server routes now adapt the official Kalimati daily-price endpoint and Open-Meteo weather/elevation APIs. They validate response shapes, attribute source/date/retrieval time, and fail closed. Live source availability could not be verified from this environment; there is no durable market-price history.
- **Partially implemented:** irrigation and yield scenario calculators expose formulas and assumptions, use operator-supplied values, and cannot actuate hardware. No locally validated crop coefficients or independent yield model are included.
- **Implemented, not live-verified:** PostgreSQL schema/migration tooling; scrypt-password accounts; hashed opaque sessions; farmer/agronomist/admin roles; farm membership authorization; one-time hashed device tokens; validated, idempotent telemetry ingestion; bounded history; and computed stale-device alerts. The worktree has no configured PostgreSQL service, so database migrations and SQL flows have not been run against a live database.
- **Partially implemented:** sensor APIs accept authenticated normalized JSON, but there is no LoRaWAN webhook verification, hardware enrollment, calibration metadata, alert delivery, retention policy, or integration with the demo chart. No actual sensor is connected.
- **Still open:** configured/verified production database, live verification of the account quota migration, email verification/password recovery/MFA, distributed IP/device quotas and provider spend limits, expert escalation, 3D/georeferenced farm terrain, and authenticated hardware integration.
- **Partially resolved:** Tailwind CSS is now compiled locally from a locked npm dependency, and Lucide/Chart.js URLs are pinned. Fonts and these JS libraries still load from CDNs; inline code requires permissive CSP. A GitHub Actions workflow now runs the locked install, tests, build/syntax checks, and dependency audit on pushes, pull requests, or manual dispatch. No GitHub-hosted run has been verified from this worktree.

No live provider response, sensor hardware, actuator, database connection, or external deployment has been independently verified. Persistent APIs return explicit unavailable errors until a database is configured and migrated. Keep live source and hardware functionality visibly unavailable unless the configured upstream responds with a validated payload.
