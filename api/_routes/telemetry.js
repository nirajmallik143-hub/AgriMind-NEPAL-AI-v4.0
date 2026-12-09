'use strict';

const database = require('../../server/db');
const { createAuthService, readSessionToken } = require('../../server/auth');
const { checkRateLimit, guardRequest, handleApiError, parseBody } = require('../../server/api-utils');
const { sendJson, setCommonHeaders } = require('../../server/http');
const { createSensorService, DEVICE_TOKEN_PATTERN } = require('../../server/sensor-service');
const { validateTelemetryPayload, validateTelemetryQuery } = require('../../server/telemetry-validation');

const authService = createAuthService(database);
const sensorService = createSensorService(database);

module.exports = async function telemetryHandler(req, res) {
    if (req.method === 'GET') {
        if (!guardRequest(req, res, ['GET'])) return;
    } else {
        setCommonHeaders(res);
        if (req.method !== 'POST') {
            return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Use GET or POST for this endpoint.' }, {
                Allow: 'GET, POST'
            });
        }
    }
    if (!checkRateLimit(req, res, req.method === 'POST' ? 120 : 30, `telemetry-${req.method.toLowerCase()}`)) return;

    try {
        if (req.method === 'GET') {
            const user = await authService.currentUser(readSessionToken(req));
            if (!user) return sendJson(res, 401, { error: 'AUTHENTICATION_REQUIRED', message: 'Sign in to view telemetry.' });
            const validated = validateTelemetryQuery(req.query || {});
            if (!validated.ok) return sendJson(res, 400, { error: 'INVALID_INPUT', message: validated.message });
            const readings = await sensorService.readings(user, validated.value);
            return sendJson(res, 200, { readings, range: { from: validated.value.from, to: validated.value.to } });
        }

        const authorization = req.headers?.authorization;
        const match = typeof authorization === 'string' && authorization.match(/^Bearer (agri_[A-Za-z0-9_-]{43})$/);
        if (!match || !DEVICE_TOKEN_PATTERN.test(match[1])) {
            return sendJson(res, 401, { error: 'DEVICE_AUTHENTICATION_FAILED', message: 'A valid device bearer token is required.' });
        }
        const body = parseBody(req, res, 16 * 1024);
        if (!body) return;
        const validated = validateTelemetryPayload(body);
        if (!validated.ok) return sendJson(res, 400, { error: 'INVALID_INPUT', message: validated.message });
        const result = await sensorService.ingest(match[1], validated.value);
        if (!result) {
            return sendJson(res, 401, { error: 'DEVICE_AUTHENTICATION_FAILED', message: 'A valid device bearer token is required.' });
        }
        return sendJson(res, result.duplicate ? 200 : 201, result);
    } catch (error) {
        return handleApiError(res, error, 'telemetry_request_failed');
    }
};

module.exports.config = { api: { bodyParser: { sizeLimit: '16kb' } } };
