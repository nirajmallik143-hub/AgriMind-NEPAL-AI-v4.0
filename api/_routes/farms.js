'use strict';

const database = require('../../server/db');
const { createAuthService, readSessionToken } = require('../../server/auth');
const { guardRequest, checkRateLimit, parseBody, handleApiError } = require('../../server/api-utils');
const { sendJson } = require('../../server/http');
const { createFarmService } = require('../../server/farm-service');
const { validateFarmPayload } = require('../../server/farm-validation');

const authService = createAuthService(database);
const farmService = createFarmService(database);

module.exports = async function farmsHandler(req, res) {
    if (!guardRequest(req, res, ['GET', 'POST'])) return;
    if (!checkRateLimit(req, res, 30, 'farms')) return;
    try {
        const user = await authService.currentUser(readSessionToken(req));
        if (!user) return sendJson(res, 401, { error: 'AUTHENTICATION_REQUIRED', message: 'Sign in to access farms.' });
        if (req.method === 'GET') {
            return sendJson(res, 200, { farms: await farmService.list(user) });
        }
        const body = parseBody(req, res, 16 * 1024);
        if (!body) return;
        const validated = validateFarmPayload(body);
        if (!validated.ok) return sendJson(res, 400, { error: 'INVALID_INPUT', message: validated.message });
        return sendJson(res, 201, { farm: await farmService.create(user, validated.value) });
    } catch (error) {
        return handleApiError(res, error, 'farms_request_failed');
    }
};

module.exports.config = { api: { bodyParser: { sizeLimit: '16kb' } } };
