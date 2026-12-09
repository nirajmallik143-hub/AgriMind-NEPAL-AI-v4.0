'use strict';

const { consumeRateLimit, isSameOrigin, sendJson, setCommonHeaders } = require('../../server/http');
const { getWeather, WEATHER_LOCATIONS } = require('../../server/providers');

module.exports = async function weatherHandler(req, res) {
    setCommonHeaders(res);
    if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Use GET for this endpoint.' }, { Allow: 'GET' });
    }
    if (!isSameOrigin(req)) {
        return sendJson(res, 403, { error: 'ORIGIN_NOT_ALLOWED', message: 'Cross-origin requests are not allowed.' });
    }
    const limit = consumeRateLimit(req, 30, 60_000, Date.now(), 'weather');
    if (!limit.allowed) {
        return sendJson(res, 429, { error: 'RATE_LIMITED', message: 'Too many requests. Please wait and try again.' }, { 'Retry-After': String(limit.retryAfter) });
    }
    const location = typeof req.query?.location === 'string' ? req.query.location : '';
    if (!Object.hasOwn(WEATHER_LOCATIONS, location)) {
        return sendJson(res, 400, { error: 'INVALID_LOCATION', message: 'Choose a supported Nepal forecast location.' });
    }
    try {
        const result = await getWeather(location);
        return sendJson(res, 200, result, { 'Cache-Control': 'public, max-age=300' });
    } catch (error) {
        console.error(JSON.stringify({
            event: 'weather_provider_failed',
            location,
            code: typeof error?.code === 'string' ? error.code : 'PROVIDER_ERROR'
        }));
        return sendJson(res, 502, {
            error: 'WEATHER_DATA_UNAVAILABLE',
            message: 'The Open-Meteo forecast is unavailable. Current weather is not being inferred from sample data.'
        });
    }
};
