# Device Integration

## Current status

The repository includes PostgreSQL device registration, one-time bearer-token provisioning, telemetry ingestion/history APIs, device revocation, and computed stale/no-reading alerts. These APIs require a configured/migrated database and authenticated farm membership, but **no physical sensor, LoRaWAN network server, pump, or valve is connected**. The dashboard's zone readings and chart remain illustrative and do not display ingested telemetry. The irrigation button changes only local demo state; it cannot send a command. Do not label displayed sample values as live.

## Device registration

1. Register/sign into a farmer account and create a farm.
2. Register a device using `POST /api/devices` with a farm ID, display name, and optional node identifier. A farm owner, assigned agronomist, or administrator is required.
3. Store the returned `deviceToken` securely in the gateway/node. The server stores only its SHA-256 hash and only returns the raw token at enrollment. Use HTTPS. Revoke a lost/exposed token using `DELETE /api/devices?id=<device-uuid>`; create a replacement device to provision a new secret.
4. Configure the gateway to send normalized JSON to `POST /api/telemetry` with `Authorization: Bearer agri_<device-token>`.

The global `agronomist` role must be assigned by an administrator before that account can be added to a farm. Public account registration cannot choose roles.

## Implemented telemetry envelope

```json
{
  "sampleId": "3b4ea5ca-0bb5-42ef-88d2-485d3b24e7bd",
  "observedAt": "2026-12-02T12:00:00Z",
  "readings": [
    { "metric": "soil_moisture_pct", "value": 34.2 },
    { "metric": "soil_ph", "value": 6.4 },
    { "metric": "air_temperature_c", "value": 18.1 },
    { "metric": "air_humidity_pct", "value": 71 },
    { "metric": "rainfall_mm", "value": 0 },
    { "metric": "tank_level_pct", "value": 82 }
  ]
}
```

The device bearer token—not a body field—determines device and farm ownership. `sampleId` must be a UUID and is idempotent per device. `observedAt` must include a timezone, be no older than 30 days, and no more than five minutes in the future. Submit 1–9 unique readings, each with a supported metric and bounded numeric value. Units are derived server-side; the API does not accept caller-supplied units. Exact limits are in [API.md](API.md).

## Provisioning and LoRaWAN

The JSON ingestion endpoint is not a LoRaWAN integration. Before connecting nodes or a network server:

1. Add the network server's signed webhook verification; do not forward unsigned callbacks or trust a client-supplied device ID.
2. Define counter/replay semantics, calibration metadata, sensor quality flags, source/gateway timestamps, and firmware identity.
3. Store calibration basis and quality state alongside raw measurements. `soil_moisture_pct` currently records the sensor's percentage but not whether it is volumetric water content or plant-available water fraction. Never pass it directly to the irrigation planner without calibration/conversion.
4. Add a telemetry retention schedule, backups, restore tests, and per-device quotas. No automated retention or backup policy is configured.
5. Mark missing/stale readings explicitly. The current `/api/alerts` endpoint computes `awaiting_first_reading` and `stale` states after 24 hours; it does not persist alerts, send notifications, or mark actual network connectivity.
6. Keep gateway/webhook credentials server-side and rotate/revoke exposed credentials.

## Actuator safety contract (future work)

There is no actuator endpoint. A future implementation must require an authenticated and authorized operator, an explicit confirmation tied to a specific device/action/duration, freshness checks for safety-critical telemetry, water availability checks, hardware interlocks, idempotency, command expiry, a signed device acknowledgement, timeout/failure handling, and an immutable audit record. Loss of network or stale telemetry must fail safe; the interface must never report success before hardware acknowledgement.

Never connect a pump or valve to the demo irrigation button.
