# Nepal Agriculture Roadmap

This roadmap separates shipped prototype changes from future integration work. Nothing below should be described as a live farm service until it is implemented, sourced, tested, and deployed.

## Foundation implemented in this worktree

- Removed fake Kalimati prices, random price changes, unsupported yield uplift, fictional active-device states, and advice-shaped AI outage fallbacks.
- Marked sample sensor/weather/chart values as illustrative and made irrigation simulation local-only.
- Added farmer registration/sign-in/sign-out with scrypt password hashes, opaque revocable server-side sessions, and a minimal account UI. AI calls require an active session in addition to opt-in activation.
- Added PostgreSQL migrations and APIs for farms, farm memberships, admin role changes, one-time sensor-token provisioning/revocation, validated/idempotent telemetry ingestion, bounded history, and computed stale/no-reading alerts.
- Added API/unit handler tests, GitHub Actions CI configuration, project docs, local checks, and Vercel headers.
- Added fixed-source adapters for official Kalimati latest-day prices, Open-Meteo area forecasts, and Open-Meteo elevation samples. Provider response fixtures are tested; live source access still needs deployment verification.
- Added transparent irrigation-volume and yield-scenario calculators. Both use declared/user-supplied assumptions and cannot control hardware.
- Added a Kavre/Kaski 2D shaded-relief view from an approximate elevation grid; 3D terrain and farm-boundary overlays remain future work.
- The database is not configured or integration-tested in this worktree; sensor APIs are not connected to physical devices or the illustrative dashboard chart.

## P0 — safe pilot boundary

- Add email verification, password recovery, MFA, account lifecycle controls, and a security review before a public pilot.
- Extend the PostgreSQL-backed AI per-user minute quotas with distributed IP/device limits, provider budget alerts, request abuse controls, and audit retention/monitoring. Non-AI rate limits and AI IP guards are currently process-local best-effort.
- Review Gemini data handling, model availability, Nepali output quality, agricultural safety, and escalation wording with Nepal-based agronomists.
- Complete keyboard/screen-reader review, Nepali translation, mobile/low-bandwidth testing, and third-party asset hardening.

## P1 — configure and validate farm/sensor data

- Configure PostgreSQL, apply/test migrations, and define retention, backup/restore, and deletion policies. Current SQL authorization paths have unit coverage but no live database integration run.
- Add field/crop/season management and a farm/device administration UI; the current account and farm/device APIs are not fully represented in the dashboard.
- Add signed LoRaWAN/webhook verification, calibration/quality metadata, gateway provenance, and per-device quotas. The current ingest route accepts normalized JSON with a device bearer token only.
- Connect telemetry to a separate real-data view only after calibration/source metadata is available. Keep demo mode separate and label source, measurement time, device status, and stale state.

## P2 — advisory and water planning

- Add crop/variety/growth-stage and verified soil/weather inputs.
- Implement a deterministic irrigation recommendation model with rainfall forecast, soil characteristics, crop coefficients, water availability, and uncertainty.
- Require human confirmation, safety interlocks, device acknowledgement, timeout handling, and audit records before any physical irrigation action.
- Create expert escalation workflow for uncertain/high-risk diagnoses. Validate image models locally against representative Nepal crop images and track false positives/negatives.

## P3 — trusted market and weather intelligence

- Verify live accessibility and the current response contract of the official Kalimati endpoint before relying on integration.
- Add durable daily price snapshots and crop-wise price history with source, retrieval time, market/date, crop/grade/unit, and missing-data status.
- Compare local farmer prices only when the farmer supplies a traceable source and date.
- Use verified weather feeds with a disclosed source and timestamp. Never infer live conditions from a static profile.

## P4 — yield and field visualization

- Build yield estimates only with documented crop/season/soil/weather assumptions, validation data, and uncertainty intervals.
- Obtain appropriate elevation/field boundaries for Kavre and Kaski before rendering farm-level terrain.
- Validate the current 2D elevation sample against trusted local data; consider an optional 3D layer only when it improves a real workflow and can retain an accessible low-resource fallback.

## Release gate

Do not call the project production-ready until security review, data provenance, authentication/authorization, integration tests, accessibility/mobile checks, backup/recovery, operational monitoring, agronomist review, and a verified deployment are complete.
