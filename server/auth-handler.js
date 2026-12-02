'use strict';

const { createAuthService, expiredSessionCookie, readSessionToken, sessionCookie } = require('./auth');
const database = require('./db');
const { guardRequest, checkRateLimit, parseBody, handleApiError } = require('./api-utils');
const { sendJson } = require('./http');
const { validateLoginPayload, validateRegistrationPayload } = require('./user-validation');

const defaultAuthService = createAuthService(database);
const AUTH_LIMITS = Object.freeze({ register: 5, login: 10, logout: 20, session: 60 });

function createAuthHandler(action, { authService = defaultAuthService, rateLimit = checkRateLimit } = {}) {
    if (!['register', 'login', 'logout', 'session'].includes(action)) {
        throw new Error('Unsupported authentication action.');
    }
    const method = action === 'session' ? 'GET' : 'POST';

    return async function authHandler(req, res) {
        if (!guardRequest(req, res, [method])) return;
        if (!rateLimit(req, res, AUTH_LIMITS[action], `auth-${action}`)) return;

        try {
            if (action === 'session') {
                const user = await authService.currentUser(readSessionToken(req));
                return sendJson(res, 200, { user });
            }

            if (action === 'logout') {
                await authService.logout(readSessionToken(req));
                res.setHeader('Set-Cookie', expiredSessionCookie(req));
                return sendJson(res, 200, { ok: true });
            }

            const body = parseBody(req, res, 16 * 1024);
            if (!body) return;
            const validated = action === 'register'
                ? validateRegistrationPayload(body)
                : validateLoginPayload(body);
            if (!validated.ok) {
                return sendJson(res, 400, { error: 'INVALID_INPUT', message: validated.message });
            }

            const result = action === 'register'
                ? await authService.register(validated.value)
                : await authService.login(validated.value);
            if (!result) {
                return sendJson(res, 401, {
                    error: 'INVALID_CREDENTIALS',
                    message: 'Email or password is incorrect.'
                });
            }
            if (action === 'register') {
                res.setHeader('Set-Cookie', sessionCookie(result.sessionToken, req));
                return sendJson(res, 201, { user: result.user });
            }
            res.setHeader('Set-Cookie', sessionCookie(result.sessionToken, req));
            return sendJson(res, 200, { user: result.user });
        } catch (error) {
            if (action === 'register' && error?.code === '23505') {
                return sendJson(res, 409, {
                    error: 'ACCOUNT_UNAVAILABLE',
                    message: 'An account could not be created with those details.'
                });
            }
            return handleApiError(res, error, `auth_${action}_failed`);
        }
    };
}

module.exports = { createAuthHandler };
