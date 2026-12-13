'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const alertsHandler = require('../api/_routes/alerts');
const devicesHandler = require('../api/_routes/devices');
const farmsHandler = require('../api/_routes/farms');
const sessionHandler = require('../api/_routes/auth/session');
const telemetryHandler = require('../api/_routes/telemetry');

function request(method, { body, query = {}, headers = {} } = {}) {
    return {
        method,
        body,
        query,
        headers: {
            host: 'localhost',
            'content-type': 'application/json',
            ...headers
        },
        socket: { remoteAddress: '198.51.100.230' }
    };
}

async function invoke(handler, req) {
    const res = {
        headers: {},
        statusCode: 200,
        setHeader(name, value) {
            this.headers[name.toLowerCase()] = value;
        },
        end(body) {
            this.body = body;
        }
    };
    await handler(req, res);
    return { ...res, json: JSON.parse(res.body || 'null') };
}

test('unauthenticated browser requests cannot access farms, devices, history, alerts, or user records', async () => {
    const farms = await invoke(farmsHandler, request('GET'));
    const devices = await invoke(devicesHandler, request('GET', { query: { farmId: 'd783f2ac-b954-4f4a-9a69-f776ca14d300' } }));
    const history = await invoke(telemetryHandler, request('GET', { query: { farmId: 'd783f2ac-b954-4f4a-9a69-f776ca14d300' } }));
    const alerts = await invoke(alertsHandler, request('GET', { query: { farmId: 'd783f2ac-b954-4f4a-9a69-f776ca14d300' } }));
    const session = await invoke(sessionHandler, request('GET'));

    for (const response of [farms, devices, history, alerts]) {
        assert.equal(response.statusCode, 401);
        assert.equal(response.json.error, 'AUTHENTICATION_REQUIRED');
    }
    assert.equal(session.statusCode, 200);
    assert.deepEqual(session.json, { user: null });
});

test('device telemetry refuses missing or malformed bearer credentials before database access', async () => {
    const missing = await invoke(telemetryHandler, request('POST', { body: {} }));
    assert.equal(missing.statusCode, 401);
    assert.equal(missing.json.error, 'DEVICE_AUTHENTICATION_FAILED');

    const malformed = await invoke(telemetryHandler, request('POST', {
        body: {},
        headers: { authorization: 'Bearer not-a-device-token' }
    }));
    assert.equal(malformed.statusCode, 401);
    assert.equal(malformed.json.error, 'DEVICE_AUTHENTICATION_FAILED');
});
