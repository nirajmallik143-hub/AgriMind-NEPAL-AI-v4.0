'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createAuthHandler } = require('../server/auth-handler');
const { createSessionToken } = require('../server/auth');

function makeRequest({ method = 'POST', body, headers = {}, remoteAddress = '198.51.100.220' } = {}) {
    return {
        method,
        body,
        headers: { 'content-type': 'application/json', host: 'localhost', ...headers },
        socket: { remoteAddress }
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

function authService(overrides = {}) {
    return {
        currentUser: async () => null,
        login: async () => null,
        logout: async () => undefined,
        register: async input => ({
            user: { id: 'user-id', name: input.name, email: input.email, role: 'farmer' },
            sessionToken: createSessionToken()
        }),
        ...overrides
    };
}

const allowRateLimit = () => true;

test('registration rejects role injection and does not create an account', async () => {
    let called = false;
    const handler = createAuthHandler('register', {
        authService: authService({ register: async () => { called = true; } }),
        rateLimit: allowRateLimit
    });
    const response = await invoke(handler, makeRequest({
        body: {
            name: 'Farmer',
            email: 'farmer@example.np',
            password: 'a long passphrase 2048',
            role: 'admin'
        }
    }));
    assert.equal(response.statusCode, 400);
    assert.equal(called, false);
});

test('registration sets an HttpOnly session cookie and never returns the bearer token', async () => {
    const handler = createAuthHandler('register', {
        authService: authService(),
        rateLimit: allowRateLimit
    });
    const response = await invoke(handler, makeRequest({
        body: {
            name: 'Farmer',
            email: 'Farmer@example.np',
            password: 'a long passphrase 2048'
        },
        headers: { 'x-forwarded-proto': 'https' }
    }));
    assert.equal(response.statusCode, 201);
    assert.equal(response.json.user.role, 'farmer');
    assert.equal(Object.hasOwn(response.json, 'sessionToken'), false);
    assert.match(response.headers['set-cookie'], /HttpOnly; SameSite=Lax/);
    assert.match(response.headers['set-cookie'], /; Secure$/);
});

test('login uses one generic response for invalid credentials and logout expires the cookie', async () => {
    const login = createAuthHandler('login', {
        authService: authService(),
        rateLimit: allowRateLimit
    });
    const failed = await invoke(login, makeRequest({
        body: { email: 'farmer@example.np', password: 'wrong-password' }
    }));
    assert.equal(failed.statusCode, 401);
    assert.equal(failed.json.error, 'INVALID_CREDENTIALS');

    let revoked = false;
    const logout = createAuthHandler('logout', {
        authService: authService({ logout: async token => { revoked = token !== null; } }),
        rateLimit: allowRateLimit
    });
    const token = createSessionToken();
    const result = await invoke(logout, makeRequest({
        body: {},
        headers: { cookie: `agrimind_session=${token}` }
    }));
    assert.equal(result.statusCode, 200);
    assert.equal(revoked, true);
    assert.match(result.headers['set-cookie'], /Max-Age=0/);
});

test('authentication endpoints reject cross-origin requests and surface missing database configuration', async () => {
    const handler = createAuthHandler('register', {
        authService: authService({
            register: async () => {
                const error = new Error('not configured');
                error.name = 'DatabaseConfigurationError';
                error.code = 'DATABASE_NOT_CONFIGURED';
                const { DatabaseConfigurationError } = require('../server/db');
                throw new DatabaseConfigurationError(error.code, error.message);
            }
        }),
        rateLimit: allowRateLimit
    });
    const body = { name: 'Farmer', email: 'farmer@example.np', password: 'a long passphrase 2048' };
    const crossOrigin = await invoke(handler, makeRequest({
        body,
        headers: { origin: 'https://attacker.example', 'x-forwarded-for': '198.51.100.221' }
    }));
    assert.equal(crossOrigin.statusCode, 403);

    const unavailable = await invoke(handler, makeRequest({
        body,
        headers: { 'x-forwarded-for': '198.51.100.222' }
    }));
    assert.equal(unavailable.statusCode, 503);
    assert.equal(unavailable.json.error, 'DATABASE_NOT_CONFIGURED');
});
