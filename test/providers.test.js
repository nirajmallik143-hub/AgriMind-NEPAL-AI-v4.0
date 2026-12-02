'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
    buildElevationCoordinates,
    normalizeElevationResponse,
    normalizeMarketResponse,
    normalizeWeatherResponse,
    requestJson
} = require('../server/providers');

test('provider JSON reader enforces its response-size limit', async () => {
    await assert.rejects(
        requestJson('https://provider.example/data', {
            fetchImpl: async () => ({
                ok: true,
                headers: { get: () => '1000001' },
                text: async () => {
                    throw new Error('oversized response should not be read');
                }
            })
        }),
        { code: 'PROVIDER_RESPONSE_TOO_LARGE' }
    );

    await assert.rejects(
        requestJson('https://provider.example/data', {
            fetchImpl: async () => new Response('x'.repeat(1_000_001))
        }),
        { code: 'PROVIDER_RESPONSE_TOO_LARGE' }
    );
});

test('Kalimati adapter preserves source date and rejects unusable price rows', () => {
    const result = normalizeMarketResponse({
        date: '2082-11-18',
        prices: [
            {
                commodity: 'Tomato Large',
                prices: { unit: 'KG', minimum: 'NPR 50.00', maximum: '70.00', average: '60.00' }
            },
            { commodity: 'Malformed', unit: 'KG', minimum: -5, maximum: 10, average: 2 }
        ]
    }, '2026-03-19T00:00:00.000Z');

    assert.equal(result.marketDate, '2082-11-18');
    assert.equal(result.prices.length, 1);
    assert.equal(result.omittedRowCount, 1);
    assert.equal(result.prices[0].averageNpr, 60);
    assert.match(result.source, /^https:\/\/kalimatimarket\.gov\.np\//);
});

test('Kalimati adapter fails closed when the provider shape or date is missing', () => {
    assert.throws(() => normalizeMarketResponse({ prices: [] }), { code: 'PROVIDER_SCHEMA_INVALID' });
    assert.throws(() => normalizeMarketResponse({ date: 'today', prices: [{ name: 'X' }] }), { code: 'PROVIDER_SCHEMA_INVALID' });
});

test('weather adapter only accepts complete current and daily forecast arrays', () => {
    const weather = normalizeWeatherResponse({
        latitude: 27.62,
        longitude: 85.52,
        current: {
            time: '2026-03-19T09:00',
            temperature_2m: 18.5,
            relative_humidity_2m: 51,
            precipitation: 0,
            weather_code: 1
        },
        daily: {
            time: ['2026-03-19', '2026-03-20'],
            precipitation_sum: [0, 2.5],
            temperature_2m_max: [20, 21],
            temperature_2m_min: [8, 9]
        }
    }, 'dhulikhel', '2026-03-19T00:00:00.000Z');

    assert.equal(weather.location, 'Dhulikhel, Kavre');
    assert.equal(weather.current.temperatureC, 18.5);
    assert.equal(weather.daily[1].precipitationSumMm, 2.5);
    assert.match(weather.locationType, /not an on-farm observation/);
    assert.throws(() => normalizeWeatherResponse({ current: {}, daily: {} }, 'dhulikhel'), { code: 'PROVIDER_SCHEMA_INVALID' });
});

test('terrain adapter returns a fixed 9x9 area sample and rejects missing elevations', () => {
    const coordinates = buildElevationCoordinates('kaski');
    const heights = Array.from({ length: 81 }, (_, index) => 500 + index);
    const terrain = normalizeElevationResponse({ elevation: heights }, 'kaski');

    assert.equal(coordinates.latitudes.length, 81);
    assert.equal(terrain.size, 9);
    assert.equal(terrain.minimumMeters, 500);
    assert.equal(terrain.maximumMeters, 580);
    assert.match(terrain.siteType, /not a surveyed farm boundary/);
    assert.throws(() => normalizeElevationResponse({ elevation: [1, 2] }, 'kaski'), { code: 'PROVIDER_SCHEMA_INVALID' });
});
