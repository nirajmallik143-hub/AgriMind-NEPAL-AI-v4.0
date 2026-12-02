# Contributing

Contributions are welcome, especially work that improves data provenance, safety, accessibility, and field reliability without implying integrations that are not configured.

## Development setup

1. Use Node.js 20 or newer.
2. Run `npm ci`.
3. For static UI work, serve the repository root with `python3 -m http.server 8000`.
4. For persistent API work, configure a development PostgreSQL database. Export `DATABASE_MIGRATION_URL` in the shell before `npm run db:migrate`; the migration script does not read `.env.local`. Then run `npx vercel dev`, which reads `.env.local` for API routes.
5. For local Vercel API routes, copy `.env.example` to `.env.local` and run `npx vercel dev`. Keep `AI_PUBLIC_ENABLED=false` unless you understand the public-access and cost implications.

## Before submitting

```sh
npm run build
npm test
npm audit --audit-level=high
```

Include focused tests for new server behavior. For UI work, check keyboard use, mobile layout, and reduced-motion behavior. State which browser/device checks were run; do not claim a hardware, market, weather, or AI integration was verified unless it was.

## Engineering expectations

- Do not commit keys, passwords, user data, or sample credentials.
- Keep demo/synthetic values visibly distinct from real measurements.
- Never present an AI response as a confirmed diagnosis or guaranteed yield.
- Never send a physical actuator command without authentication, explicit confirmation, interlocks, acknowledgement, and auditability.
- Validate all server input and use safe DOM text APIs for model/user content.
- Use parameterized SQL and add a forward-only migration for schema changes. Never add public role selection, hardcoded admin credentials, or raw session/device tokens to database rows or logs.
- Preserve the current MIT license header and use concise, focused changes.

## Pull requests

Describe the behavior changed, safety implications, environment/configuration needs, tests run, and any known limitations. Include screenshots for visual changes where useful. GitHub Actions runs tests, build checks, and dependency auditing on pushes and pull requests; no hosted run is claimed until observed.
