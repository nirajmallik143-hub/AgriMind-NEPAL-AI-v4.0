# API Reference

These Vercel-compatible Node.js functions are under `/api`. They are not available when the page is served as plain static files. AI routes require an active account session, a server-side Gemini key, and `AI_PUBLIC_ENABLED=true`. Account, farm, device, telemetry-history, and alert APIs also require a migrated PostgreSQL database. Market, weather, elevation, and stateless planning routes remain public same-origin endpoints and do not require Gemini or database configuration.

Cookie-authenticated browser calls must be same-origin; cross-origin access is not enabled. AI, auth, farm, device, telemetry-history, alert, and planning mutations use JSON. `POST /api/telemetry` is the device-to-server exception: it authenticates a provisioned bearer token and can be called by a gateway over HTTPS without a browser session. Responses are JSON. API responses default to `Cache-Control: no-store`, while successful read-only provider responses may be cached for up to five minutes.

Provider adapters use fixed upstream URLs, an eight-second timeout, redirect rejection, schema validation, and a 1,000,000-byte streamed response limit. They do not accept caller-supplied URLs.

## Accounts and roles

### `POST /api/auth/register`

Creates an account and signs it in. Only the `name`, `email`, and `password` fields are accepted; the server always assigns the `farmer` role. Name length is 2–80 characters, email is normalized to lowercase, and passwords must be 12–128 characters (maximum 512 UTF-8 bytes). Passwords are stored as salted scrypt hashes. Email ownership is not verified.

The response contains a public user object and sets an opaque seven-day `agrimind_session` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` in production). The raw session token is never returned in JSON or stored in PostgreSQL; only its SHA-256 hash is stored.

### `POST /api/auth/login`

Accepts `{ "email": "...", "password": "..." }`. Successful login creates a new revocable session cookie. Invalid credentials return a generic `401 INVALID_CREDENTIALS` response.

### `POST /api/auth/logout`

Revokes the current server-side session and expires the cookie.

### `GET /api/auth/session`

Returns `{ "user": null }` when signed out, or `{ "user": { "id", "name", "email", "role" } }`.

### `POST /api/admin/user-role`

Administrator-only. Request: `{ "userId": "<uuid>", "role": "farmer" | "agronomist" | "admin" }`. Role changes are recorded in `audit_logs`; the final active administrator cannot be demoted through this route. The first admin must be bootstrapped by an authorized database operator after registering the account. Open registration cannot assign privileged roles.

## Farms and memberships

### `GET /api/farms`

Requires a session. Farmers and agronomists see farms where they have a membership; administrators see all farms. Results are capped at 200.

### `POST /api/farms`

Requires a farmer or administrator session. Example:

```json
{
  "name": "North terrace",
  "region": "midhills",
  "district": "Kavrepalanchok",
  "latitude": 27.62,
  "longitude": 85.52
}
```

Regions are `terai`, `midhills`, and `himalaya`. Coordinates are optional but must be provided together and fall within the configured Nepal bounds. The creator receives the farm-owner membership.

### `POST /api/farm-members`

Farm owner or administrator only. Request: `{ "farmId": "<uuid>", "userId": "<uuid>", "role": "agronomist" | "viewer" }`. An `agronomist` farm role can only be granted to a global agronomist account. Ownership cannot be changed through this endpoint.

## Sensor devices and telemetry

### `GET /api/devices?farmId=<uuid>`

Requires farm membership. Returns device metadata and one of `awaiting_first_reading`, `reporting_recently`, `stale`, or `revoked`. “Reporting recently” means a telemetry timestamp within 24 hours; it is not a hardware connection check.

### `POST /api/devices`

Farm owner, agronomist member, or administrator only. Request:

```json
{
  "farmId": "<uuid>",
  "name": "North-field node",
  "nodeIdentifier": "AA:BB:01"
}
```

`nodeIdentifier` is optional and unique among active devices on a farm. The response includes a random `deviceToken` **once**. Store it securely in the node or gateway; PostgreSQL stores only a SHA-256 hash. Use HTTPS and revoke the device with `DELETE /api/devices?id=<device-uuid>` if the credential is lost or exposed. A replacement credential requires registering a new device.

### `POST /api/telemetry`

Device/gateway ingestion using `Authorization: Bearer agri_<device-token>`. The bearer token maps the request to its device and farm; clients cannot choose a `deviceId` or `farmId` in the body.

```json
{
  "sampleId": "3b4ea5ca-0bb5-42ef-88d2-485d3b24e7bd",
  "observedAt": "2026-12-02T11:55:00Z",
  "readings": [
    { "metric": "soil_moisture_pct", "value": 42.1 },
    { "metric": "soil_ph", "value": 6.4 },
    { "metric": "air_temperature_c", "value": 18.2 }
  ]
}
```

`sampleId` is a UUID used for per-device idempotency. `observedAt` must include a timezone, be no more than 30 days old, and be no more than five minutes in the future. Submit 1–9 distinct readings per sample. Supported metric units/ranges: `soil_moisture_pct` (%; 0–100), `soil_ph` (pH; 0–14), `nitrogen_mg_kg`, `phosphorus_mg_kg`, `potassium_mg_kg` (mg/kg; 0–20,000), `air_temperature_c` (C; −40–80), `air_humidity_pct` (%; 0–100), `rainfall_mm` (mm; 0–500), and `tank_level_pct` (%; 0–100). The server derives units; caller-supplied units are rejected.

The moisture metric is a device-reported percentage with no calibration basis stored. It may be volumetric water content or another sensor scale and **must not be passed directly to the irrigation planner**, which expects a plant-available root-zone water fraction.

A new sample returns `201 { "accepted": true, "duplicate": false }`; a repeated `(device, sampleId)` returns `200 { "accepted": false, "duplicate": true }`. Samples and readings are written transactionally. This API is a generic authenticated JSON ingestion endpoint, not a LoRaWAN network-server integration.

### `GET /api/telemetry?farmId=<uuid>&deviceId=<uuid>&metric=<metric>&from=<ISO>&to=<ISO>&limit=<1-500>`

Requires farm membership. `deviceId`, `metric`, `from`, and `to` are optional; default range is the last seven days. The maximum query window is 90 days and results are capped at 500. Results include observed and received timestamps.

### `GET /api/alerts?farmId=<uuid>`

Returns computed alerts for active devices with no reading yet or no reading in the past 24 hours. These alerts are not persisted or sent as notifications.

## `POST /api/assistant`

Ask a farming question in English or Nepali. The route has no live market/weather search, and its region value is a user-selected demo profile—not a verified farm location.

Request:

```json
{
  "message": "What observations could help distinguish common maize leaf problems?",
  "language": "en",
  "region": "midhills",
  "history": []
}
```

Rules:

- `message`: 1–2,000 characters.
- `language`: `en` or `ne`.
- `region`: `terai`, `midhills`, or `himalaya`.
- `history`: optional array of up to 8 `{ "role": "user" | "model", "text": "..." }` items, each 1–2,000 characters.
- Response generation is bounded to 900 tokens and a 20-second upstream timeout.

Successful response:

```json
{
  "answer": "AI-generated answer text",
  "disclaimer": "AI-generated information can be wrong. This is not a confirmed diagnosis or a device command."
}
```

## `POST /api/diagnose`

Request a cautious review of one crop image. It is not a validated disease classifier. The model is instructed to describe visible evidence, communicate uncertainty, avoid chemical dosages, and suggest local expert review when needed.

Request:

```json
{
  "imageBase64": "<base64 bytes without a data-URL prefix>",
  "mimeType": "image/jpeg",
  "region": "midhills",
  "language": "en"
}
```

Rules:

- MIME must be `image/jpeg`, `image/png`, or `image/webp`.
- Decoded image must be non-empty and no larger than 3 MiB.
- Base64 must be canonical, and file signature must match the MIME type.
- Browser preview and server processing do not persist the file. If enabled, the server forwards it to Google Gemini.
- The Vercel JSON body parser limit is 4.5 MiB to accommodate the base64 request.

## `GET /api/market`

Fetches the official Kalimati daily-price endpoint: `https://kalimatimarket.gov.np/api/daily-prices/en`. The response is shown only when the upstream date and at least one price row can be parsed and validated. Unsupported or unavailable feed responses produce `502 MARKET_DATA_UNAVAILABLE`; no sample prices are substituted.

Successful response includes the source market date as supplied by Kalimati, a server retrieval timestamp, the official source URL, and rows shaped as `{ "commodity", "unit", "minimumNpr", "maximumNpr", "averageNpr" }`. The page displays up to six rows and warns if source rows could not be normalized. This endpoint provides latest-day data only; the app does not persist price history or calculate local farmer comparisons.

## `GET /api/weather?location=...`

Fetches current conditions and a three-day forecast from Open-Meteo. `location` must be one of `bharatpur`, `dhulikhel`, `pokhara`, or `jomsom`; arbitrary coordinates and upstream URLs are not accepted. The response includes the representative town, current temperature/humidity/precipitation/weather code, daily precipitation and temperature ranges, source, and retrieval time.

This is a town-area forecast, not an on-farm measurement or a verified Nepal Department of Hydrology and Meteorology observation. If the provider is unavailable or its response shape is unsupported, the route returns `502 WEATHER_DATA_UNAVAILABLE`.

## `GET /api/elevation?site=...`

Returns an Open-Meteo elevation-model grid for `site=kavre` (Dhulikhel area) or `site=kaski` (Pokhara area). The response contains a 9×9 row-major elevation array, minimum/maximum/center values, source description, and retrieval time. The dashboard renders the values as a 2D shaded-relief view.

The sample is not a surveyed farm boundary or parcel-level height measurement. The route returns `502 TERRAIN_DATA_UNAVAILABLE` rather than synthetic heights if the provider is unavailable.

## `POST /api/irrigation-plan`

Accepts `crop` (`potato`, `maize`, `paddy`, `cardamom`, or `other`), `growthStage` (`establishment`, `vegetative`, `flowering`, `fruiting`, or `maturity`), plus numeric `soilMoisturePct`, `targetMoisturePct`, `rootZoneAvailableWaterMm`, `effectiveRainNext24hMm`, `fieldAreaM2`, `deliveryEfficiencyPct`, and `availableWaterLiters`.

`soilMoisturePct` and `targetMoisturePct` represent the measured/target fraction of **plant-available root-zone water capacity**; they are not generic volumetric water content (VWC) percentages. Calibrate/convert sensor readings against soil properties before entering them. `rootZoneAvailableWaterMm` is the available water capacity for the active root zone.

The formula is:

```text
soil deficit (mm) = max(0, target available-water fraction % - measured fraction %) / 100 × root-zone available water capacity (mm)
net irrigation (mm) = max(0, soil deficit - effective rainfall (mm))
gross water (L) = net irrigation (mm) × area (m²) / delivery efficiency
```

The result reports `no_irrigation_indicated`, `insufficient_water`, or `planning_only`, states its assumptions, and always sets `physicalActuationEnabled: false`. Inputs are operator-supplied; values are not pulled from a sensor or verified local crop model. No pump or valve can be operated through this endpoint.

## `POST /api/yield-scenario`

Accepts `crop`, `season`, `source`, `fieldAreaM2`, and ordered `lowYieldKgPerHa`, `expectedYieldKgPerHa`, and `highYieldKgPerHa` values. It scales that user-provided range by the entered area and labels the result as a scenario projection. It is not an independent crop model or guaranteed yield forecast.

## Error responses

Errors have `{ "error": "CODE", "message": "..." }` shape.

| HTTP | Codes / conditions |
| --- | --- |
| `400` | `INVALID_INPUT`, malformed or schema-invalid JSON object |
| `401` | `AUTHENTICATION_REQUIRED`, `INVALID_CREDENTIALS`, or `DEVICE_AUTHENTICATION_FAILED` |
| `403` | `ORIGIN_NOT_ALLOWED`, `ROLE_NOT_ALLOWED` |
| `405` | `METHOD_NOT_ALLOWED` (`Allow` matches the route method) |
| `404` | `FARM_NOT_FOUND`, `DEVICE_NOT_FOUND`, or `USER_NOT_FOUND` |
| `413` | `INVALID_REQUEST`, body too large |
| `415` | `INVALID_REQUEST`, wrong content type |
| `429` | `RATE_LIMITED`, includes `Retry-After` |
| `409` | `ACCOUNT_UNAVAILABLE`, `DEVICE_IDENTIFIER_UNAVAILABLE`, `FARM_OWNER_IMMUTABLE`, or `LAST_ADMIN_REQUIRED` |
| `500` | `AI_CONFIGURATION_INVALID` |
| `502` | `AI_UNAVAILABLE`, `MARKET_DATA_UNAVAILABLE`, `WEATHER_DATA_UNAVAILABLE`, `TERRAIN_DATA_UNAVAILABLE`; no diagnosis, market quote, weather observation, or action is confirmed |
| `503` | `AI_NOT_CONFIGURED`, `AI_PUBLIC_ACCESS_DISABLED`, `DATABASE_NOT_CONFIGURED`, or `DATABASE_UNAVAILABLE` |

## Rate limits and authentication

After authentication, `/api/assistant` allows 12 requests per account per minute and `/api/diagnose` allows 4; PostgreSQL stores these counters atomically so the account quota is shared across instances. A process-local per-address guard is also applied at twice each AI endpoint's account limit. These AI quotas require migration `002_api_user_rate_limits.sql` and are not provider spend budgets; open signup and unverified accounts remain a risk. Other process-local per-address limits include 5 registrations/minute, 10 logins/minute, 20 logouts/minute, 60 session checks/minute, 20 market/planning requests/minute, 30 weather requests/minute, 12 elevation requests/minute, 30 farm/device/alert requests, 20 membership changes/minute, 10 admin role changes/minute, 120 telemetry POSTs/minute, and 30 telemetry GETs/minute. Vercel instances do not share those counters, so they are best-effort guards—not reliable quotas. Password recovery/MFA and distributed IP/device quotas are not implemented. Do not expose paid AI endpoints on an unrestricted public deployment.
