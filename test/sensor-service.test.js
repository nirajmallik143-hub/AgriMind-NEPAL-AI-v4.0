'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { HttpError } = require('../server/errors');
const {
    createDeviceToken,
    createSensorService,
    deviceStatus,
    hashDeviceToken
} = require('../server/sensor-service');

const FARM_ID = 'd783f2ac-b954-4f4a-9a69-f776ca14d300';
const DEVICE_ID = '92d48cdd-95c3-4629-9b96-72ef59237a86';
const SAMPLE_ID = '3b4ea5ca-0bb5-42ef-88d2-485d3b24e7bd';

test('device status distinguishes revoked, awaiting, stale, and recent reports', () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    assert.equal(deviceStatus({ revokedAt: '2026-12-02T11:00:00Z' }, now), 'revoked');
    assert.equal(deviceStatus({ lastSeenAt: null }, now), 'awaiting_first_reading');
    assert.equal(deviceStatus({ lastSeenAt: '2026-12-01T11:00:00Z' }, now), 'stale');
    assert.equal(deviceStatus({ lastSeenAt: '2026-12-02T11:59:00Z' }, now), 'reporting_recently');
});

test('device tokens are high-entropy bearer secrets stored only as hashes', async () => {
    const token = createDeviceToken();
    assert.match(token, /^agri_[A-Za-z0-9_-]{43}$/);
    assert.match(hashDeviceToken(token), /^[0-9a-f]{64}$/);
    assert.notEqual(hashDeviceToken(token), token);
});

test('telemetry ingestion locks the device, stores validated readings, and hashes the token', async () => {
    const token = createDeviceToken();
    const calls = [];
    const database = {
        query: async () => ({ rows: [] }),
        withTransaction: async callback => callback({
            query: async (sql, values) => {
                calls.push({ sql, values });
                if (sql.includes('FROM sensor_devices') && sql.includes('FOR UPDATE')) {
                    return { rows: [{ id: DEVICE_ID, farm_id: FARM_ID }], rowCount: 1 };
                }
                if (sql.includes('INSERT INTO telemetry_samples')) {
                    return { rows: [{ id: 'a5186260-d171-4f31-9242-d914272a27ce' }], rowCount: 1 };
                }
                return { rows: [], rowCount: 1 };
            }
        })
    };
    const service = createSensorService(database);
    const result = await service.ingest(token, {
        sampleId: SAMPLE_ID,
        observedAt: '2026-12-02T11:55:00.000Z',
        readings: [
            { metric: 'soil_moisture_pct', value: 42, unit: '%' },
            { metric: 'soil_ph', value: 6.2, unit: 'pH' }
        ]
    });

    assert.deepEqual(result, { accepted: true, duplicate: false });
    assert.equal(calls[0].values[0], hashDeviceToken(token));
    assert.notEqual(calls[0].values[0], token);
    assert.equal(calls.filter(call => call.sql.includes('INSERT INTO sensor_readings')).length, 2);
});

test('telemetry ingestion is idempotent and rejects unknown device credentials', async () => {
    const token = createDeviceToken();
    let duplicate = false;
    let knownDevice = true;
    const database = {
        withTransaction: async callback => callback({
            query: async sql => {
                if (sql.includes('FROM sensor_devices') && sql.includes('FOR UPDATE')) {
                    return knownDevice
                        ? { rows: [{ id: DEVICE_ID, farm_id: FARM_ID }], rowCount: 1 }
                        : { rows: [], rowCount: 0 };
                }
                if (sql.includes('INSERT INTO telemetry_samples')) {
                    return duplicate ? { rows: [], rowCount: 0 } : { rows: [{ id: 'sample-row' }], rowCount: 1 };
                }
                return { rows: [], rowCount: 1 };
            }
        })
    };
    const service = createSensorService(database);
    const sample = {
        sampleId: SAMPLE_ID,
        observedAt: '2026-12-02T11:55:00.000Z',
        readings: [{ metric: 'soil_ph', value: 6.2, unit: 'pH' }]
    };
    duplicate = true;
    assert.deepEqual(await service.ingest(token, sample), { accepted: false, duplicate: true });
    knownDevice = false;
    assert.equal(await service.ingest(token, sample), null);
    assert.equal(await service.ingest('invalid', sample), null);
});

test('viewer memberships cannot register devices', async () => {
    const database = {
        withTransaction: async callback => callback({
            query: async () => ({ rows: [{ farm_role: 'viewer' }], rowCount: 1 })
        })
    };
    const service = createSensorService(database);
    await assert.rejects(
        service.registerDevice(
            { id: 'user-id', role: 'farmer' },
            { farmId: FARM_ID, name: 'Soil sensor', nodeIdentifier: null }
        ),
        error => error instanceof HttpError && error.status === 403
    );
});
