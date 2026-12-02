'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
    validateTelemetryPayload,
    validateTelemetryQuery
} = require('../server/telemetry-validation');

const FARM_ID = 'd783f2ac-b954-4f4a-9a69-f776ca14d300';
const DEVICE_ID = '92d48cdd-95c3-4629-9b96-72ef59237a86';
const SAMPLE_ID = '3b4ea5ca-0bb5-42ef-88d2-485d3b24e7bd';
const NOW = Date.parse('2026-12-02T12:00:00.000Z');

test('telemetry requires bounded metric values and timestamped UUID samples', () => {
    const result = validateTelemetryPayload({
        sampleId: SAMPLE_ID,
        observedAt: '2026-12-02T11:55:00Z',
        readings: [
            { metric: 'soil_moisture_pct', value: 45.5 },
            { metric: 'soil_ph', value: 6.4 }
        ]
    }, NOW);
    assert.equal(result.ok, true);
    assert.equal(result.value.readings[0].unit, '%');
    assert.equal(result.value.readings[1].unit, 'pH');

    assert.equal(validateTelemetryPayload({
        sampleId: SAMPLE_ID,
        observedAt: '2026-12-02T11:55:00Z',
        readings: [{ metric: 'soil_ph', value: 15 }]
    }, NOW).ok, false);
    assert.equal(validateTelemetryPayload({
        sampleId: SAMPLE_ID,
        observedAt: '2026-02-31T11:55:00Z',
        readings: [{ metric: 'soil_ph', value: 6 }]
    }, NOW).ok, false);
    assert.equal(validateTelemetryPayload({
        sampleId: SAMPLE_ID,
        observedAt: '2026-12-02T11:55:00Z',
        readings: [
            { metric: 'soil_ph', value: 6 },
            { metric: 'soil_ph', value: 6.2 }
        ]
    }, NOW).ok, false);
});

test('telemetry queries require farm scope and cap the requested history window', () => {
    const query = validateTelemetryQuery({
        farmId: FARM_ID,
        deviceId: DEVICE_ID,
        metric: 'soil_moisture_pct',
        limit: '250'
    }, NOW);
    assert.equal(query.ok, true);
    assert.equal(query.value.limit, 250);
    assert.equal(query.value.farmId, FARM_ID);

    assert.equal(validateTelemetryQuery({ farmId: FARM_ID, limit: '501' }, NOW).ok, false);
    assert.equal(validateTelemetryQuery({
        farmId: FARM_ID,
        from: '2026-08-01T00:00:00Z',
        to: '2026-12-02T12:00:00Z'
    }, NOW).ok, false);
    assert.equal(validateTelemetryQuery({ farmId: FARM_ID, deviceId: ['duplicate'] }, NOW).ok, false);
});
