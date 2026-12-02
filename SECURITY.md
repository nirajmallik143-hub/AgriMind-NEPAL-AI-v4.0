# Security Policy

## Current security posture

This repository is a prototype. The browser contains no Gemini API key, database URL, password hash, session secret, device token, or direct Gemini URL. Serverless AI endpoints validate input, verify image signatures and limits, reject cross-origin browser requests, require an active session, enforce a PostgreSQL-backed per-account minute quota plus a best-effort per-instance IP guard, disable caching, and return explicit errors. Vercel security headers are defined in `vercel.json`.

The AI functions are **disabled by default**. A request requires `AI_PUBLIC_ENABLED=true`, an authenticated session, and an available migrated database for the shared per-account quota. Open signup, unverified accounts, and per-minute quotas are not adequate controls for public, paid AI access; keep AI disabled on an unrestricted deployment until identity verification, distributed IP/device controls, and provider spend limits exist.

Farmer registration, farms, memberships, sensor devices, telemetry, audit events, and sessions use PostgreSQL when configured. Passwords are stored as salted scrypt hashes. Session and sensor bearer tokens are random, and only SHA-256 token hashes are persisted; session cookies are `HttpOnly`, `SameSite=Lax`, `Secure` in production, and seven-day expiring. Public registration always assigns the farmer role. Farm reads/writes are scoped through memberships, and admin role changes are audited; the last active admin cannot be demoted through the API.

Market, weather, and elevation handlers use fixed upstream URLs, reject redirects, time out provider requests, cap streamed responses at 1,000,000 bytes, validate response shapes, and do not accept caller-controlled URLs or coordinates. These responses are still external data and must not be treated as agronomic recommendations. Planning endpoints use user-supplied values and cannot actuate hardware.

## Supported versions

Only the current default branch is maintained. This is not a production-supported agricultural safety system.

## Reporting a vulnerability

Please do not publish exploitable details in a public issue. Use GitHub’s private vulnerability reporting/security advisory feature for this repository. Include a minimal reproduction, impact, and affected commit where possible. Do not include real farmer data, credentials, API keys, or private images.

## Secret handling

- Store `GEMINI_API_KEY` in the Vercel project’s server-side environment settings or ignored `.env.local`.
- Store `DATABASE_URL` (and optional direct `DATABASE_MIGRATION_URL`) in server-side environment settings or an ignored local environment file. Use a provider pooler for serverless runtime and a direct connection for migrations.
- Keep `AI_PUBLIC_ENABLED=false` unless the deployment has appropriate access and cost controls.
- Never add credentials to `index.html`, client JavaScript, README examples, issues, logs, or commits. The `.env.example` database URL is a placeholder, not a usable credential.
- `.env.example` contains placeholders only; `.gitignore` excludes local environment files.
- If a credential is exposed, revoke/rotate it with its provider. Do not rely on deleting the committed text.
- Register a new sensor token only through an authenticated farm-owner/agronomist/admin session. The raw device token appears once in the registration response; store it only on the gateway/device and revoke the device if exposed.
- Bootstrap the first admin only through an authorized database operator. Do not add a default admin password, public role-selection field, or admin seed credential.

## API and upload protections

- AI routes accept only `POST application/json`, check same-origin requests, enforce message/body limits, and do not enable CORS.
- Account routes reject cross-origin requests, set a same-site session cookie, use generic invalid-login errors, and do not return session tokens in JSON. Logout revokes the database session.
- Image analysis accepts only JPEG/PNG/WebP data with matching signatures and a 3 MiB decoded limit. Image data is sent to Google Gemini if enabled; it is not stored by this app.
- Sensor ingestion requires a device-specific bearer token over HTTPS, maps the token to its farm server-side, validates timestamps/metrics/units/ranges, deduplicates samples, and commits each sample plus readings atomically. Device tokens can be revoked.
- All API SQL values are parameterized. Do not add SQL built from caller-controlled strings; telemetry filters are assembled only from fixed fields and parameter placeholders.
- AI per-account minute quotas are stored atomically in PostgreSQL; the accompanying IP guard and other endpoint limits remain process-local. Add distributed IP/device controls, email verification, and provider budget alerts before public deployment.
- AI output remains untrusted. It is rendered as text, not HTML, and can still be inaccurate or unsafe. The assistant prompt is not a substitute for expert review.
- Public provider and calculator endpoints have no user authentication or durable quotas. Market history is not stored.

## Known gaps

- The database migration and APIs are implemented but no managed database is configured or live integration-tested in this worktree. There is no email verification, account recovery, MFA, account deletion, data-retention policy, backup/restore test, or user-facing admin console.
- Non-AI endpoint rate limits and AI IP guards are process-local. There is no distributed per-IP or per-device quota, provider spend budget, or signed LoRaWAN/webhook verification; direct ingestion is a bearer-token JSON endpoint only.
- Telemetry is persisted if a database is configured, but sensor calibration basis is not stored; raw `soil_moisture_pct` must not be sent to the irrigation planner without conversion to plant-available root-zone water fraction.
- Tailwind CSS is built locally from a locked npm dependency, but Lucide, Chart.js, and Google Fonts still load from third-party CDNs without subresource integrity. Review/self-host these assets before production.
- The current CSP permits inline scripts/styles to support the original single-file app and event handlers and retains the former Tailwind CDN allowlist. This reduces CSP’s XSS protection; externalize code and review the policy before production.
- An unreferenced `assets/terrain.js` file remains in the source tree and imports a remote Three.js module. `index.html` does not load this file; keep it disabled and review/remove it before production deployment.
- No automated penetration test or external provider integration test has been performed.
- A GitHub Actions workflow is configured for push, pull-request, and manual runs, but no GitHub-hosted run has been verified from this worktree. Local checks are available via `npm run build`, `npm test`, and `npm audit --audit-level=high`.

## Security checks

```sh
npm run build
npm test
npm audit --audit-level=high
npm run db:migrate
```

Apply migrations only from a trusted operator environment with a configured PostgreSQL URL; use `DATABASE_MIGRATION_URL` for a direct connection if runtime traffic uses a transaction pooler. `npm audit` covers npm dependencies only; it does not scan runtime CDNs or Vercel settings.
