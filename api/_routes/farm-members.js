'use strict';

const database = require('../../server/db');
const { createAuthService, readSessionToken } = require('../../server/auth');
const { guardRequest, checkRateLimit, parseBody, handleApiError } = require('../../server/api-utils');
const { sendJson } = require('../../server/http');
const { createFarmService } = require('../../server/farm-service');
const { validateFarmMemberPayload } = require('../../server/farm-validation');

const authService = createAuthService(database);
const farmService = createFarmService(database);

module.exports = async function farmMembersHandler(req, res) {
    if (!guardRequest(req, res, ['POST'])) return;
    if (!checkRateLimit(req, res, 20, 'farm-members')) return;
    try {
        const user = await authService.currentUser(readSessionToken(req));
        if (!user) return sendJson(res, 401, { error: 'AUTHENTICATION_REQUIRED', message: 'Sign in to manage farm memberships.' });
        const body = parseBody(req, res, 16 * 1024);
        if (!body) return;
        const validated = validateFarmMemberPayload(body);
        if (!validated.ok) return sendJson(res, 400, { error: 'INVALID_INPUT', message: validated.message });
        const membership = await farmService.addMember(user, validated.value);
        return sendJson(res, 201, { membership });
    } catch (error) {
        return handleApiError(res, error, 'farm_membership_request_failed');
    }
};

module.exports.config = { api: { bodyParser: { sizeLimit: '16kb' } } };
