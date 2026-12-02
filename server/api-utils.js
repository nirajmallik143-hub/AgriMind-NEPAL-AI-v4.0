'use strict';

const {
    consumeRateLimit,
    isSameOrigin,
    readJsonBody,
    sendJson,
    setCommonHeaders
} = require('./http');
const { DatabaseConfigurationError } = require('./db');
const { HttpError } = require('./errors');

function guardRequest(req, res, methods) {
    setCommonHeaders(res);
    if (!methods.includes(req.method)) {
        sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: `Use ${methods.join(' or ')} for this endpoint.` }, {
            Allow: methods.join(', ')
        });
        return false;
    }
    if (!isSameOrigin(req)) {
        sendJson(res, 403, { error: 'ORIGIN_NOT_ALLOWED', message: 'Cross-origin requests are not allowed.' });
        return false;
    }
    return true;
}

function parseBody(req, res, maxBytes) {
    const parsed = readJsonBody(req, maxBytes);
    if (!parsed.ok) {
        const code = parsed.status === 413 ? 'REQUEST_TOO_LARGE'
            : parsed.status === 415 ? 'UNSUPPORTED_MEDIA_TYPE'
                : 'INVALID_REQUEST';
        sendJson(res, parsed.status, { error: code, message: parsed.message });
        return null;
    }
    return parsed.value;
}

function checkRateLimit(req, res, limit, scope, windowMs = 60_000) {
    const result = consumeRateLimit(req, limit, windowMs, Date.now(), scope);
    if (!result.allowed) {
        sendJson(res, 429, { error: 'RATE_LIMITED', message: 'Too many requests. Please wait and try again.' }, {
            'Retry-After': String(result.retryAfter)
        });
        return false;
    }
    return true;
}

function handleApiError(res, error, event) {
    if (error instanceof HttpError) {
        return sendJson(res, error.status, { error: error.code, message: error.message });
    }

    const databaseError = error instanceof DatabaseConfigurationError ||
        (typeof error?.code === 'string' &&
            (/^[0-9A-Z]{5}$/.test(error.code) ||
                /^(?:ECONN|ENOTFOUND$|ETIMEDOUT$|EHOST|EPIPE$)/.test(error.code)));
    const code = typeof error?.code === 'string' ? error.code : 'INTERNAL_ERROR';
    console.error(JSON.stringify({ event, code }));
    if (databaseError) {
        return sendJson(res, 503, {
            error: error instanceof DatabaseConfigurationError
                ? error.code
                : 'DATABASE_UNAVAILABLE',
            message: 'Persistent data is temporarily unavailable. Configure and migrate the database before retrying.'
        });
    }
    return sendJson(res, 500, { error: 'INTERNAL_ERROR', message: 'The request could not be completed.' });
}

module.exports = {
    checkRateLimit,
    guardRequest,
    handleApiError,
    parseBody
};
