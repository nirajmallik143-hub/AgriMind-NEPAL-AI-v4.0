'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assistantHandler = require('../api/_routes/assistant');
const diagnoseHandler = require('../api/_routes/diagnose');
const elevationHandler = require('../api/_routes/elevation');
const irrigationPlanHandler = require('../api/_routes/irrigation-plan');
const marketHandler = require('../api/_routes/market');
const weatherHandler = require('../api/_routes/weather');
const yieldScenarioHandler = require('../api/_routes/yield-scenario');
const { consumeRateLimit } = require('../server/http');
const { buildAssistantPayload, createAiHandler } = require('../server/ai');
const { validateAssistantPayload } = require('../server/validation');
const { createSessionToken } = require('../server/auth');

const authenticatedTestToken = createSessionToken();
const allowUserRateLimit = { consume: async () => ({ allowed: true, retryAfter: 0 }) };
const authenticatedAssistantHandler = createAiHandler({
    endpoint: '/api/assistant-test',
    limit: 12,
    maxBodyBytes: 32 * 1024,
    validate: validateAssistantPayload,
    buildPayload: buildAssistantPayload,
    rateLimiter: allowUserRateLimit,
    authService: {
        currentUser: async token => token === authenticatedTestToken
            ? { id: '4c71a58f-fb50-4a56-9b5b-2b3455b7cd55', role: 'farmer' }
            : null
    }
});

function makeRequest({ method = 'POST', body, headers = {}, query = {}, remoteAddress = '127.0.0.1' } = {}) {
    return {
        method,
        body,
        headers: {
            'content-type': 'application/json',
            host: 'localhost',
            ...headers
        },
        socket: { remoteAddress },
        query
    };
}

function makeResponse() {
    return {
        headers: {},
        statusCode: 200,
        setHeader(name, value) {
            this.headers[name.toLowerCase()] = value;
        },
        end(body) {
            this.body = body;
        }
    };
}

async function invoke(handler, request) {
    const response = makeResponse();
    await handler(request, response);
    return { ...response, json: JSON.parse(response.body || 'null') };
}

test('AI routes reject non-POST and cross-origin requests', async () => {
    const methodResponse = await invoke(assistantHandler, makeRequest({ method: 'GET' }));
    assert.equal(methodResponse.statusCode, 405);
    assert.equal(methodResponse.headers.allow, 'POST');

    const originResponse = await invoke(assistantHandler, makeRequest({
        headers: { origin: 'https://attacker.example', 'x-forwarded-for': '198.51.100.91' }
    }));
    assert.equal(originResponse.statusCode, 403);
});

test('AI route returns an explicit unavailable response when no server key is configured', async () => {
    const previousKey = process.env.GEMINI_API_KEY;
    const previousEnabled = process.env.AI_PUBLIC_ENABLED;
    delete process.env.GEMINI_API_KEY;
    process.env.AI_PUBLIC_ENABLED = 'true';
    try {
        const response = await invoke(assistantHandler, makeRequest({
            body: { message: 'How should I check soil moisture?', language: 'en', region: 'midhills', history: [] },
            headers: { 'x-forwarded-for': '198.51.100.92' }
        }));
        assert.equal(response.statusCode, 503);
        assert.equal(response.json.error, 'AI_NOT_CONFIGURED');
    } finally {
        if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = previousKey;
        if (previousEnabled === undefined) delete process.env.AI_PUBLIC_ENABLED;
        else process.env.AI_PUBLIC_ENABLED = previousEnabled;
    }
});

test('AI routes stay closed unless public access is explicitly enabled', async () => {
    const previousKey = process.env.GEMINI_API_KEY;
    const previousEnabled = process.env.AI_PUBLIC_ENABLED;
    process.env.GEMINI_API_KEY = 'test-only-not-a-real-secret';
    delete process.env.AI_PUBLIC_ENABLED;
    try {
        const response = await invoke(assistantHandler, makeRequest({
            body: { message: 'What should I observe?', language: 'en', region: 'midhills', history: [] },
            headers: { 'x-forwarded-for': '198.51.100.95' }
        }));
        assert.equal(response.statusCode, 503);
        assert.equal(response.json.error, 'AI_PUBLIC_ACCESS_DISABLED');
    } finally {
        if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = previousKey;
        if (previousEnabled === undefined) delete process.env.AI_PUBLIC_ENABLED;
        else process.env.AI_PUBLIC_ENABLED = previousEnabled;
    }
});

test('Gemini key is sent only in a server-side header, never in the request URL', async () => {
    const previousKey = process.env.GEMINI_API_KEY;
    const previousEnabled = process.env.AI_PUBLIC_ENABLED;
    const previousFetch = global.fetch;
    process.env.GEMINI_API_KEY = 'test-only-not-a-real-secret';
    process.env.AI_PUBLIC_ENABLED = 'true';
    let captured;
    global.fetch = async (url, options) => {
        captured = { url: String(url), options };
        return {
            ok: true,
            json: async () => ({ candidates: [{ content: { parts: [{ text: 'Check the crop and ask an expert if symptoms spread.' }] } }] })
        };
    };

    try {
        const response = await invoke(authenticatedAssistantHandler, makeRequest({
            body: { message: 'What should I observe?', language: 'en', region: 'terai', history: [] },
            headers: {
                cookie: `agrimind_session=${authenticatedTestToken}`,
                'x-forwarded-for': '198.51.100.93'
            }
        }));
        assert.equal(response.statusCode, 200);
        assert.match(response.json.answer, /ask an expert/);
        assert.equal(new URL(captured.url).search, '');
        assert.equal(captured.options.headers['x-goog-api-key'], 'test-only-not-a-real-secret');
    } finally {
        global.fetch = previousFetch;
        if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = previousKey;
        if (previousEnabled === undefined) delete process.env.AI_PUBLIC_ENABLED;
        else process.env.AI_PUBLIC_ENABLED = previousEnabled;
    }
});

test('AI endpoints require a valid session when enabled', async () => {
    const previousKey = process.env.GEMINI_API_KEY;
    const previousEnabled = process.env.AI_PUBLIC_ENABLED;
    const previousFetch = global.fetch;
    process.env.GEMINI_API_KEY = 'test-only-not-a-real-secret';
    process.env.AI_PUBLIC_ENABLED = 'true';
    let contacted = false;
    global.fetch = async () => {
        contacted = true;
        throw new Error('Unauthenticated request must not reach Gemini.');
    };
    try {
        const response = await invoke(assistantHandler, makeRequest({
            body: { message: 'What should I observe?', language: 'en', region: 'terai', history: [] },
            headers: { 'x-forwarded-for': '198.51.100.96' }
        }));
        assert.equal(response.statusCode, 401);
        assert.equal(response.json.error, 'AUTHENTICATION_REQUIRED');
        assert.equal(contacted, false);
    } finally {
        global.fetch = previousFetch;
        if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = previousKey;
        if (previousEnabled === undefined) delete process.env.AI_PUBLIC_ENABLED;
        else process.env.AI_PUBLIC_ENABLED = previousEnabled;
    }
});

test('AI endpoints enforce the authenticated user quota before contacting Gemini', async () => {
    const previousKey = process.env.GEMINI_API_KEY;
    const previousEnabled = process.env.AI_PUBLIC_ENABLED;
    const previousFetch = global.fetch;
    process.env.GEMINI_API_KEY = 'test-only-not-a-real-secret';
    process.env.AI_PUBLIC_ENABLED = 'true';
    let quotaRequest;
    let contacted = false;
    global.fetch = async () => {
        contacted = true;
        throw new Error('A rate-limited request must not reach Gemini.');
    };
    const handler = createAiHandler({
        endpoint: '/api/assistant',
        limit: 12,
        maxBodyBytes: 32 * 1024,
        validate: validateAssistantPayload,
        buildPayload: buildAssistantPayload,
        authService: {
            currentUser: async token => token === authenticatedTestToken
                ? { id: '4c71a58f-fb50-4a56-9b5b-2b3455b7cd55', role: 'farmer' }
                : null
        },
        rateLimiter: {
            consume: async (...args) => {
                quotaRequest = args;
                return { allowed: false, retryAfter: 17 };
            }
        }
    });

    try {
        const response = await invoke(handler, makeRequest({
            body: { message: 'What should I observe?', language: 'en', region: 'midhills', history: [] },
            headers: {
                cookie: `agrimind_session=${authenticatedTestToken}`,
                'x-forwarded-for': '198.51.100.191'
            }
        }));
        assert.equal(response.statusCode, 429);
        assert.equal(response.headers['retry-after'], '17');
        assert.deepEqual(quotaRequest, ['4c71a58f-fb50-4a56-9b5b-2b3455b7cd55', '/api/assistant', 12]);
        assert.equal(contacted, false);
    } finally {
        global.fetch = previousFetch;
        if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = previousKey;
        if (previousEnabled === undefined) delete process.env.AI_PUBLIC_ENABLED;
        else process.env.AI_PUBLIC_ENABLED = previousEnabled;
    }
});

test('AI endpoints fail closed when shared quota storage is unavailable', async () => {
    const previousKey = process.env.GEMINI_API_KEY;
    const previousEnabled = process.env.AI_PUBLIC_ENABLED;
    const previousFetch = global.fetch;
    process.env.GEMINI_API_KEY = 'test-only-not-a-real-secret';
    process.env.AI_PUBLIC_ENABLED = 'true';
    let contacted = false;
    global.fetch = async () => {
        contacted = true;
        throw new Error('Quota storage failure must prevent a paid AI request.');
    };
    const handler = createAiHandler({
        endpoint: '/api/assistant',
        limit: 12,
        maxBodyBytes: 32 * 1024,
        validate: validateAssistantPayload,
        buildPayload: buildAssistantPayload,
        authService: {
            currentUser: async token => token === authenticatedTestToken
                ? { id: '4c71a58f-fb50-4a56-9b5b-2b3455b7cd55', role: 'farmer' }
                : null
        },
        rateLimiter: { consume: async () => { throw Object.assign(new Error('Database unavailable.'), { code: 'ECONNREFUSED' }); } }
    });

    try {
        const response = await invoke(handler, makeRequest({
            body: { message: 'What should I observe?', language: 'en', region: 'midhills', history: [] },
            headers: {
                cookie: `agrimind_session=${authenticatedTestToken}`,
                'x-forwarded-for': '198.51.100.192'
            }
        }));
        assert.equal(response.statusCode, 503);
        assert.equal(response.json.error, 'DATABASE_UNAVAILABLE');
        assert.equal(contacted, false);
    } finally {
        global.fetch = previousFetch;
        if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = previousKey;
        if (previousEnabled === undefined) delete process.env.AI_PUBLIC_ENABLED;
        else process.env.AI_PUBLIC_ENABLED = previousEnabled;
    }
});

test('image route rejects invalid bytes before contacting Gemini', async () => {
    const response = await invoke(diagnoseHandler, makeRequest({
        body: {
            imageBase64: Buffer.from('not an image').toString('base64'),
            mimeType: 'image/png',
            region: 'himalaya',
            language: 'ne'
        },
        headers: { 'x-forwarded-for': '198.51.100.94' }
    }));
    assert.equal(response.statusCode, 400);
    assert.equal(response.json.error, 'INVALID_INPUT');
});

test('data and planning routes validate requests and never dispatch hardware actions', async () => {
    const marketMethod = await invoke(marketHandler, makeRequest({ method: 'POST' }));
    assert.equal(marketMethod.statusCode, 405);

    const weatherLocation = await invoke(weatherHandler, makeRequest({
        method: 'GET',
        query: { location: 'outside-nepal' },
        remoteAddress: '198.51.100.111'
    }));
    assert.equal(weatherLocation.statusCode, 400);

    const elevationSite = await invoke(elevationHandler, makeRequest({
        method: 'GET',
        query: { site: 'unknown' },
        remoteAddress: '198.51.100.112'
    }));
    assert.equal(elevationSite.statusCode, 400);

    const irrigation = await invoke(irrigationPlanHandler, makeRequest({
        body: {
            crop: 'maize',
            growthStage: 'vegetative',
            soilMoisturePct: 20,
            targetMoisturePct: 40,
            rootZoneAvailableWaterMm: 100,
            effectiveRainNext24hMm: 5,
            fieldAreaM2: 100,
            deliveryEfficiencyPct: 80,
            availableWaterLiters: 2000
        },
        remoteAddress: '198.51.100.113'
    }));
    assert.equal(irrigation.statusCode, 200);
    assert.equal(irrigation.json.safety.physicalActuationEnabled, false);

    const yieldScenario = await invoke(yieldScenarioHandler, makeRequest({
        body: {
            crop: 'potato',
            season: '2026 spring',
            source: 'Recorded previous season plot data',
            fieldAreaM2: 1000,
            lowYieldKgPerHa: 10000,
            expectedYieldKgPerHa: 15000,
            highYieldKgPerHa: 20000
        },
        remoteAddress: '198.51.100.114'
    }));
    assert.equal(yieldScenario.statusCode, 200);
    assert.equal(yieldScenario.json.estimatesKg.expected, 1500);
});

test('in-memory rate limits are scoped per endpoint', () => {
    const request = makeRequest({ remoteAddress: '198.51.100.115' });
    assert.equal(consumeRateLimit(request, 1, 60_000, Date.now(), 'test-a').allowed, true);
    assert.equal(consumeRateLimit(request, 1, 60_000, Date.now(), 'test-a').allowed, false);
    assert.equal(consumeRateLimit(request, 1, 60_000, Date.now(), 'test-b').allowed, true);
});

test('browser code contains no Gemini endpoint or API key configuration', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.doesNotMatch(html, /generativelanguage\.googleapis\.com|GEMINI_API_KEY/);
    assert.match(html, /fetch\(path/);
    assert.match(html, /DEMO MODE — SUMMARY VALUES ARE NOT LIVE/);
    assert.match(html, /fetch\('\/api\/market'/);
    assert.match(html, /\/api\/weather\?location=/);
    assert.match(html, /\/api\/elevation\?site=/);
    assert.match(html, /\/api\/irrigation-plan/);
    assert.match(html, /\/api\/yield-scenario/);
    assert.doesNotMatch(html, /assets\/terrain\.js/);
    assert.doesNotMatch(html, /price:\s*\d+|Kalimati Mandi Synced|Autonomous Irrigation Triggered|\+38% Yield/);
});
