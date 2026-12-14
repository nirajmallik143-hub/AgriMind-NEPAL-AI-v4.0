'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const elevationHandler = require('../api/_routes/elevation');
const marketHandler = require('../api/_routes/market');
const weatherHandler = require('../api/_routes/weather');

function makeRequest(query = {}) {
    return {
        method: 'GET',
        headers: { host: 'localhost' },
        socket: { remoteAddress: '198.51.100.201' },
        query
    };
}

async function invoke(handler, request) {
    const response = {
        headers: {},
        statusCode: 200,
        setHeader(name, value) {
            this.headers[name.toLowerCase()] = value;
        },
        end(body) {
            this.body = body;
        }
    };
    await handler(request, response);
    return { ...response, json: JSON.parse(response.body || 'null') };
}

function jsonResponse(payload, headers = {}) {
    return new Response(JSON.stringify(payload), {
        headers: { 'Content-Type': 'application/json', ...headers }
    });
}

test('market route returns official source/date metadata and validates upstream parsing', async () => {
    const previousFetch = global.fetch;
    let captured;
    global.fetch = async (url, options) => {
        captured = { url: String(url), options };
        return jsonResponse({
            date: '2082-11-18',
            prices: [{
                commodity: 'Tomato Large',
                unit: 'KG',
                minimum: '50.00',
                maximum: '70.00',
                average: '60.00'
            }]
        });
    };
    try {
        const response = await invoke(marketHandler, makeRequest());
        assert.equal(response.statusCode, 200);
        assert.equal(response.json.marketDate, '2082-11-18');
        assert.equal(response.json.prices[0].averageNpr, 60);
        assert.equal(response.json.source, 'https://kalimatimarket.gov.np/api/daily-prices/en');
        assert.equal(captured.options.redirect, 'error');
    } finally {
        global.fetch = previousFetch;
    }
});

test('weather route constrains upstream coordinates to its fixed location list', async () => {
    const previousFetch = global.fetch;
    let capturedUrl;
    global.fetch = async url => {
        capturedUrl = new URL(String(url));
        return jsonResponse({
            latitude: 28.2,
            longitude: 84,
            elevation: 820,
            current: {
                time: '2026-03-19T09:00',
                temperature_2m: 18,
                relative_humidity_2m: 55,
                precipitation: 0,
                weather_code: 2
            },
            daily: {
                time: ['2026-03-19'],
                precipitation_sum: [0],
                temperature_2m_max: [20],
                temperature_2m_min: [8]
            }
        });
    };
    try {
        const response = await invoke(weatherHandler, makeRequest({ location: 'pokhara' }));
        assert.equal(response.statusCode, 200);
        assert.equal(response.json.location, 'Pokhara, Kaski');
        assert.equal(response.json.modelElevationMeters, 820);
        assert.equal(capturedUrl.hostname, 'api.open-meteo.com');
        assert.equal(capturedUrl.searchParams.get('latitude'), '28.2096');
    } finally {
        global.fetch = previousFetch;
    }
});

test('elevation route maps a fixed 9x9 source grid to the selected area', async () => {
    const previousFetch = global.fetch;
    let capturedUrl;
    global.fetch = async url => {
        capturedUrl = new URL(String(url));
        return jsonResponse({ elevation: Array.from({ length: 81 }, (_, index) => 1000 + index) });
    };
    try {
        const response = await invoke(elevationHandler, makeRequest({ site: 'kavre' }));
        assert.equal(response.statusCode, 200);
        assert.equal(response.json.size, 9);
        assert.equal(response.json.elevationsMeters.length, 81);
        assert.equal(response.json.siteType, 'regional terrain sample, not a surveyed farm boundary');
        assert.equal(capturedUrl.hostname, 'api.open-meteo.com');
        assert.equal(capturedUrl.searchParams.get('latitude').split(',').length, 81);
    } finally {
        global.fetch = previousFetch;
    }
});
