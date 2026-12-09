'use strict';

const database = require('../../server/db');
const { createAuthService, readSessionToken } = require('../../server/auth');
const { guardRequest, checkRateLimit, parseBody, handleApiError } = require('../../server/api-utils');
const { sendJson } = require('../../server/http');
const { createSensorService } = require('../../server/sensor-service');
const { validateDevicePayload } = require('../../server/farm-validation');
const { validateDeviceId, validateFarmId } = require('../../server/telemetry-validation');

const authService = createAuthService(database);
const sensorService = createSensorService(database);

module.exports = async function devicesHandler(req, res) {
    if (!guardRequest(req, res, ['GET', 'POST', 'DELETE'])) return;
    if (!checkRateLimit(req, res, 30, 'devices')) return;
    try {
        const user = await authService.currentUser(readSessionToken(req));
        if (!user) return sendJson(res, 401, { error: 'AUTHENTICATION_REQUIRED', message: 'Sign in to manage sensor devices.' });
        if (req.method === 'GET') {
            const farm = validateFarmId(req.query?.farmId);
            if (!farm.ok) return sendJson(res, 400, { error: 'INVALID_INPUT', message: farm.message });
            return sendJson(res, 200, { devices: await sensorService.listDevices(user, farm.value) });
        }
        if (req.method === 'POST') {
            const body = parseBody(req, res, 16 * 1024);
            if (!body) return;
            const validated = validateDevicePayload(body);
            if (!validated.ok) return sendJson(res, 400, { error: 'INVALID_INPUT', message: validated.message });
            const device = await sensorService.registerDevice(user, validated.value);
            return sendJson(res, 201, {
                device,
                warning: 'Copy deviceToken now. It is shown only once; store it securely on the node or gateway.'
            });
        }
        const id = validateDeviceId(req.query?.id);
        if (!id.ok) return sendJson(res, 400, { error: 'INVALID_INPUT', message: id.message });
        return sendJson(res, 200, { device: await sensorService.revokeDevice(user, id.value) });
    } catch (error) {
        if (req.method === 'POST' && error?.code === '23505') {
            return sendJson(res, 409, {
                error: 'DEVICE_IDENTIFIER_UNAVAILABLE',
                message: 'A device with that node identifier is already registered for this farm.'
            });
        }
        return handleApiError(res, error, 'devices_request_failed');
    }
};

module.exports.config = { api: { bodyParser: { sizeLimit: '16kb' } } };
