'use strict';

const { consumeRateLimit, isSameOrigin, sendJson, setCommonHeaders } = require('../../server/http');
const { getMarketPrices } = require('../../server/providers');

module.exports = async function marketHandler(req, res) {
    setCommonHeaders(res);
    if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Use GET for this endpoint.' }, { Allow: 'GET' });
    }
    if (!isSameOrigin(req)) {
        return sendJson(res, 403, { error: 'ORIGIN_NOT_ALLOWED', message: 'Cross-origin requests are not allowed.' });
    }
    const limit = consumeRateLimit(req, 20, 60_000, Date.now(), 'market');
    if (!limit.allowed) {
        return sendJson(res, 429, { error: 'RATE_LIMITED', message: 'Too many requests. Please wait and try again.' }, { 'Retry-After': String(limit.retryAfter) });
    }
    try {
        const result = await getMarketPrices();
        return sendJson(res, 200, result, { 'Cache-Control': 'public, max-age=300' });
    } catch (error) {
        console.error(JSON.stringify({
            event: 'market_provider_failed',
            code: typeof error?.code === 'string' ? error.code : 'PROVIDER_ERROR'
        }));
        return sendJson(res, 502, {
            error: 'MARKET_DATA_UNAVAILABLE',
            message: 'The official Kalimati feed is unavailable or returned an unsupported response. No market prices are shown.'
        });
    }
};
