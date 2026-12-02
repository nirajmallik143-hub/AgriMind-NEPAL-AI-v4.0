# Deployment

No deployment has been run or verified for this repository. The configuration is prepared for Vercel static hosting plus Node.js serverless functions.

## Prerequisites

- A Vercel project connected to this repository.
- Node.js 20+ configured for function builds.
- A managed PostgreSQL database with TLS; use its serverless/pooled URL for runtime traffic and a direct URL for schema migrations.
- A Google Gemini API key only if you intend to run AI endpoints.
- Outbound HTTPS access from the deployment to the official Kalimati API and Open-Meteo. If either source is unreachable, its endpoint returns an unavailable response and the UI does not substitute sample values.

## Vercel setup

1. Import the repository in Vercel and select the repository root as the project root.
2. Use the **Other** framework preset. Keep the output directory unset so Vercel serves `index.html` from the repository root and discovers the files under `/api`.
3. Use Node.js 20 or newer. The functions rely on the runtime's native `fetch`.
4. Configure environment variables in the Vercel project settings:
   - `DATABASE_URL`: server-side PostgreSQL runtime connection URL. Use a provider pooler compatible with serverless traffic.
   - `DATABASE_MIGRATION_URL`: optional direct PostgreSQL connection URL for migrations. Keep it private and do not use a transaction-pooler endpoint for advisory-lock migrations.
   - `GEMINI_API_KEY`: secret, server-side only.
   - `GEMINI_MODEL`: optional; defaults to `gemini-2.5-flash`.
   - `AI_PUBLIC_ENABLED`: keep `false` until authentication, email verification, and AI cost/abuse controls have been reviewed.
   - No environment variable is needed for market, weather, elevation, or stateless planning endpoints.
5. Apply the database schema once from a trusted environment using Node.js 20+ and the direct migration URL:

   ```sh
   export DATABASE_MIGRATION_URL='postgresql://…'
   npm run db:migrate
   ```

   The command requires the URL in the process environment; `.env.local` is not automatically loaded by the migration script. If `DATABASE_MIGRATION_URL` is unset, it uses `DATABASE_URL`. Do not run schema migrations from a user request or every serverless function startup.
6. Deploy to a protected preview first. Check browser console/network errors, `/api` behavior, database connectivity, and response security headers before considering a public release.

### Bootstrap the first administrator

1. Keep `AI_PUBLIC_ENABLED=false` and deploy/migrate a protected environment.
2. Register the administrator's account using the farmer-account form.
3. Using an authorized `psql` session connected to the database, promote only that operator-controlled email address:

   ```sql
   UPDATE users
   SET role = 'admin', updated_at = now()
   WHERE email = lower('operator-controlled@example.np')
     AND role = 'farmer';
   ```

   Confirm exactly one row changed. Subsequent role changes can use the administrator-only `/api/admin/user-role` route and are audited. Public registration cannot request a privileged role.

AI endpoints require a valid session, `AI_PUBLIC_ENABLED=true`, a Gemini key, and a migrated PostgreSQL database for shared per-account minute quotas. Open signup, lack of email verification, and absence of provider spend limits still make public paid AI unsafe; use deployment protection and provider budgets.

## Local API preview

```sh
npm ci
cp .env.example .env.local
# Add DATABASE_URL (and optionally DATABASE_MIGRATION_URL) only to the ignored local file.
# Export the direct migration URL in the shell before running the migration script.
export DATABASE_MIGRATION_URL='postgresql://…'
npm run db:migrate
# Keep AI_PUBLIC_ENABLED=false unless testing in a protected environment.
npx vercel dev
```

The static-only alternative `python3 -m http.server 8000` previews the UI but does not execute Vercel API routes. The API will return a static 404 in that mode.

## Verification checklist

```sh
npm run build
npm test
npm audit --audit-level=high
npm run db:migrate
```

After deployment, verify:

- The homepage loads at `/` and no frontend request goes directly to `generativelanguage.googleapis.com`.
- `GET /api/assistant` returns `405`; invalid JSON, unsupported images, and cross-origin requests are rejected.
- With no AI configuration, valid AI requests return an explicit `503`; no canned diagnosis appears.
- With AI enabled but no valid session, assistant and diagnosis requests return `401` before calling Gemini.
- Auth routes set an HttpOnly, SameSite session cookie; registration cannot select a role; logout revokes the server session.
- Farm and device API requests cannot access farms outside the active user's membership; a viewer cannot enroll/revoke devices.
- A registered device's raw bearer token is shown only once; telemetry is rejected for invalid/revoked tokens, malformed timestamps, duplicate metrics, and out-of-range values.
- Duplicate telemetry `sampleId` values are idempotent, history queries are farm-scoped and bounded, and stale/no-reading alerts are explicit.
- `GET /api/market`, `/api/weather?location=dhulikhel`, and `/api/elevation?site=kavre` either return source-attributed validated data or explicit provider errors.
- Irrigation and yield forms return transparent estimates and do not send hardware commands.
- Vercel response headers include the configured CSP, frame, MIME, referrer, and transport policies.
- No `.env.local`, secret, or real farmer image is committed or included in logs.

There is no deployment URL or configured database in this worktree because no deployment/database integration was performed. Provider adapters have fixture tests but could not reach their external sources from the development environment; confirm them in a protected deployment before describing them as operational.

## Production gaps

The repository includes database migrations and auth/farm/device/telemetry APIs, but this environment has no configured PostgreSQL service and those APIs, including the new account quota migration, have not been integration-tested against a live database. Email verification, recovery/MFA, distributed IP/device quotas, provider spend budgets, LoRaWAN network-server verification, telemetry retention/backups, expert escalation, and device actuation remain absent. Do not treat this configuration as a production pilot without completing the security and operational items in [SECURITY.md](../SECURITY.md) and [ARCHITECTURE.md](../ARCHITECTURE.md).

## Rollback and secret rotation

Disable AI by setting `AI_PUBLIC_ENABLED=false` or removing the Gemini key, then redeploy. If a key is exposed, revoke it with Google and create a replacement; do not rely on deleting the committed value.
