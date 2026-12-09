'use strict';

const database = require('../../server/db');
const { createAuthService, readSessionToken } = require('../../server/auth');
const { guardRequest, checkRateLimit, handleApiError } = require('../../server/api-utils');
const { sendJson } = require('../../server/http');
const { createSensorService } = require('../../server/sensor-service');
const { validateFarmId } = require('../../server/telemetry-validation');

const authService = createAuthService(database);
const sensorService = createSensorService(database);

module.exports = async function alertsHandler(req, res) {
    if (!guardRequest(req, res, ['GET'])) return;
    if (!checkRateLimit(req, res, 30, 'alerts')) return;
    try {
        const user = await authService.currentUser(readSessionToken(req));
        if (!user) return sendJson(res, 401, { error: 'AUTHENTICATION_REQUIRED', message: 'Sign in to view sensor alerts.' });
        const farm = validateFarmId(req.query?.farmId);
        if (!farm.ok) return sendJson(res, 400, { error: 'INVALID_INPUT', message: farm.message });
        return sendJson(res, 200, await sensorService.alerts(user, farm.value));
    } catch (error) {
        return handleApiError(res, error, 'alerts_request_failed');
    }
};
