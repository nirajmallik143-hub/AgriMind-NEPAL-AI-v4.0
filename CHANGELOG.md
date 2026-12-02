# Changelog

## 11.0.0 — 2026-12-02

### Added

- PostgreSQL schema migration tooling for accounts, sessions, farms/memberships, devices, telemetry, and audit records.
- Farmer-only self-registration, scrypt password hashes, hashed opaque sessions, secure same-site cookies, logout revocation, and administrator role management with last-admin protection.
- PostgreSQL-backed per-account minute quotas for authenticated AI requests, with a process-local per-address guard as a secondary safeguard.
- Farm-scoped authorization, one-time sensor bearer credentials, revocation, bounded/idempotent telemetry ingestion, 90-day history queries, and computed stale/no-reading alerts.
- Dashboard sign-in/register/sign-out controls; AI endpoints now require an authenticated account in addition to server configuration and explicit opt-in.
- Server-side Vercel-compatible Gemini assistant and image-review endpoints with validation, same-origin checks, bounded request sizes, shared account quotas, local address guards, timeouts, and safe error responses.
- Kalimati latest-day market adapter, Open-Meteo weather/elevation adapters, and source/retrieval metadata with fail-closed provider errors.
- Stateless, assumption-explicit irrigation and user-supplied yield scenario calculators; neither can operate hardware.
- Regional Kavre/Kaski elevation data view with a local 2D shaded-relief fallback.
- Unit/API handler tests and Node source checks.
- GitHub Actions CI for locked dependency installation, tests, build/syntax checks, and high-severity npm advisory checks.
- Architecture, security, API, deployment, device-integration, audit, contribution, and roadmap documentation.
- Demo-mode disclosure, light/dark toggle, reduced-motion styles, focus styling, skip link, and accessible status labels.
- Vercel security headers and environment-variable example.
- Compiled Tailwind CSS locally instead of relying on the runtime Play CDN.

### Changed

- Browser no longer contains a Gemini API key slot or calls the Gemini API directly.
- Sample market prices, random “refresh” results, fictional yield uplift, simulated live device status, and actionable AI outage fallbacks were removed.
- Soil readings remain illustrative/local-only. Official market prices are shown only when the upstream response can be validated; no historical price store is configured.
- Image upload is limited to JPEG/PNG/WebP and 3 MiB, with matching server-side signatures.
- Provider response bodies are streamed and capped at 1,000,000 bytes; irrigation percentage inputs are explicitly defined as plant-available water fractions, not generic volumetric water content.
- Header controls, chat input, and the illustrative chart fit narrow 320px viewports without horizontal overflow.

### Not included

- Configured/verified production database, email verification, password recovery, MFA, distributed IP/device quotas, provider spend limits, LoRaWAN webhook integration, expert escalation, market history, hardware control, georeferenced fields, or successful external deployment.
- Browser farm/device management UI, telemetry chart wiring, calibration metadata, alert delivery, and telemetry retention/backup policy.
- Live validation of third-party provider access and schemas, independently validated yield data, and a 3D terrain renderer.
- A GitHub-hosted CI run has not yet been verified.

## 4.0 baseline

- Initial uploaded single-file dashboard and MIT license.
