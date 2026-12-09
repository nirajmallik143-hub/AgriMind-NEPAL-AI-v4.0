'use strict';

const { consumeRateLimit, isSameOrigin, readJsonBody, sendJson, setCommonHeaders } = require('../../server/http');
const { calculateIrrigationPlan, validateIrrigationInput } = require('../../server/planning');

module.exports = function irrigationPlanHandler(req, res) {
    setCommonHeaders(res);
    if (req.method !== 'POST') {
        return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Use POST for this endpoint.' }, { Allow: 'POST' });
    }
    if (!isSameOrigin(req)) {
        return sendJson(res, 403, { error: 'ORIGIN_NOT_ALLOWED', message: 'Cross-origin requests are not allowed.' });
    }
    const limit = consumeRateLimit(req, 20, 60_000, Date.now(), 'irrigation-plan');
    if (!limit.allowed) {
        return sendJson(res, 429, { error: 'RATE_LIMITED', message: 'Too many requests. Please wait and try again.' }, { 'Retry-After': String(limit.retryAfter) });
    }
    const parsed = readJsonBody(req, 4096);
    if (!parsed.ok) return sendJson(res, parsed.status, { error: 'INVALID_REQUEST', message: parsed.message });
    const validation = validateIrrigationInput(parsed.value);
    if (!validation.ok) return sendJson(res, 400, { error: 'INVALID_INPUT', message: validation.message });
    return sendJson(res, 200, calculateIrrigationPlan(validation.value));
};

module.exports.config = {
    api: { bodyParser: { sizeLimit: '4kb' } }
};
