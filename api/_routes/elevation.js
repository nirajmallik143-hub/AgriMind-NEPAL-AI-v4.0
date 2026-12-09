'use strict';

const { consumeRateLimit, isSameOrigin, sendJson, setCommonHeaders } = require('../../server/http');
const { getTerrain, TERRAIN_SITES } = require('../../server/providers');

module.exports = async function elevationHandler(req, res) {
    setCommonHeaders(res);
    if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Use GET for this endpoint.' }, { Allow: 'GET' });
    }
    if (!isSameOrigin(req)) {
        return sendJson(res, 403, { error: 'ORIGIN_NOT_ALLOWED', message: 'Cross-origin requests are not allowed.' });
    }
    const limit = consumeRateLimit(req, 12, 60_000, Date.now(), 'elevation');
    if (!limit.allowed) {
        return sendJson(res, 429, { error: 'RATE_LIMITED', message: 'Too many requests. Please wait and try again.' }, { 'Retry-After': String(limit.retryAfter) });
    }
    const site = typeof req.query?.site === 'string' ? req.query.site : '';
    if (!Object.hasOwn(TERRAIN_SITES, site)) {
        return sendJson(res, 400, { error: 'INVALID_SITE', message: 'Choose Kavre or Kaski terrain.' });
    }
    try {
        const result = await getTerrain(site);
        return sendJson(res, 200, result, { 'Cache-Control': 'public, max-age=300' });
    } catch (error) {
        console.error(JSON.stringify({
            event: 'elevation_provider_failed',
            site,
            code: typeof error?.code === 'string' ? error.code : 'PROVIDER_ERROR'
        }));
        return sendJson(res, 502, {
            error: 'TERRAIN_DATA_UNAVAILABLE',
            message: 'Terrain elevation data is unavailable. No synthetic height values are substituted.'
        });
    }
};
