'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { mapSoilMoistureReadings } = require('../assets/telemetry-view');

const deviceId = '510723b1-2db1-4d15-9db6-a5f57df897c1';

function reading(sampleId, observedAt, value, extra = {}) {
    return {
        deviceId,
        deviceName: 'North field sensor',
        sampleId,
        observedAt,
        metric: 'soil_moisture_pct',
        value,
        unit: '%',
        ...extra
    };
}

test('soil-moisture history is validated and returned in chronological order', () => {
    const later = reading('0a84952b-c745-4a46-98bf-07eb73e6a14e', '2026-12-02T12:00:00Z', 42.5);
    const earlier = reading('73e8dbe0-5488-4d2c-9d0b-a12133d01ab6', '2026-12-02T08:00:00+00:00', 39.25);

    assert.deepEqual(mapSoilMoistureReadings([later, earlier]), [
        {
            deviceId,
            deviceName: 'North field sensor',
            sampleId: earlier.sampleId,
            observedAt: '2026-12-02T08:00:00.000Z',
            value: 39.25
        },
        {
            deviceId,
            deviceName: 'North field sensor',
            sampleId: later.sampleId,
            observedAt: '2026-12-02T12:00:00.000Z',
            value: 42.5
        }
    ]);
});

test('soil-moisture history rejects unsupported, malformed, and uncalibrated-range values', () => {
    const id = '0a84952b-c745-4a46-98bf-07eb73e6a14e';
    const valid = reading(id, '2026-12-02T12:00:00Z', 42.5);
    assert.throws(() => mapSoilMoistureReadings([reading(id, '2026-12-02T12:00:00Z', 42.5, { metric: 'soil_ph', unit: 'pH' })]), TypeError);
    assert.throws(() => mapSoilMoistureReadings([reading(id, '2026-12-02T12:00:00Z', 42.5, { unit: 'raw' })]), TypeError);
    assert.throws(() => mapSoilMoistureReadings([reading(id, '2026-12-02T12:00:00Z', 101)]), TypeError);
    assert.throws(() => mapSoilMoistureReadings([reading(id, '2026-12-02', 42.5)]), TypeError);
    assert.throws(() => mapSoilMoistureReadings([valid, valid]), TypeError);
    assert.throws(() => mapSoilMoistureReadings(Array(501).fill(valid)), TypeError);
});
