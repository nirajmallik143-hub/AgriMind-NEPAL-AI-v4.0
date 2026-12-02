'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
    SESSION_COOKIE_NAME,
    createAuthService,
    createSessionToken,
    expiredSessionCookie,
    hashPassword,
    hashSessionToken,
    readSessionToken,
    sessionCookie,
    verifyPassword
} = require('../server/auth');

test('passwords are stored as salted scrypt hashes and verified without plaintext storage', async () => {
    const password = 'correct horse battery staple 2048';
    const encoded = await hashPassword(password);
    assert.match(encoded, /^scrypt\$16384\$8\$1\$/);
    assert.notEqual(encoded, password);
    assert.equal(await verifyPassword(password, encoded), true);
    assert.equal(await verifyPassword('wrong password value', encoded), false);
    assert.equal(await verifyPassword(password, 'malformed'), false);
});

test('session tokens are random, hashed for storage, and read only from a single valid cookie', () => {
    const first = createSessionToken();
    const second = createSessionToken();
    assert.match(first, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(first, second);
    assert.match(hashSessionToken(first), /^[0-9a-f]{64}$/);
    assert.notEqual(hashSessionToken(first), first);

    const request = { headers: { cookie: `other=1; ${SESSION_COOKIE_NAME}=${first}` } };
    assert.equal(readSessionToken(request), first);
    assert.equal(readSessionToken({
        headers: { cookie: `${SESSION_COOKIE_NAME}=${first}; ${SESSION_COOKIE_NAME}=${second}` }
    }), null);
    assert.equal(readSessionToken({ headers: { cookie: `${SESSION_COOKIE_NAME}=invalid` } }), null);
});

test('session cookies are HttpOnly, SameSite Lax, and Secure for HTTPS', () => {
    const token = createSessionToken();
    const secureCookie = sessionCookie(token, { headers: { 'x-forwarded-proto': 'https' } });
    assert.match(secureCookie, /HttpOnly/);
    assert.match(secureCookie, /SameSite=Lax/);
    assert.match(secureCookie, /; Secure$/);
    assert.match(expiredSessionCookie({ headers: { 'x-forwarded-proto': 'https' } }), /Max-Age=0/);
    assert.doesNotMatch(sessionCookie(token, { headers: {}, socket: {} }), /; Secure/);
});

test('account registration persists a farmer role and only a session-token hash', async () => {
    const captured = [];
    const database = {
        query: async () => ({ rows: [] }),
        withTransaction: async callback => callback({
            query: async (sql, values) => {
                captured.push({ sql, values });
                return { rows: [], rowCount: 1 };
            }
        })
    };
    const auth = createAuthService(database);
    const result = await auth.register({
        name: ' किसान ',
        email: ' Farmer@Example.NP ',
        password: 'a strong passphrase 2048'
    });

    assert.equal(result.user.name, 'किसान');
    assert.equal(result.user.email, 'farmer@example.np');
    assert.equal(result.user.role, 'farmer');
    assert.equal(Object.hasOwn(result.user, 'password'), false);
    assert.equal(captured.length, 3);
    assert.match(captured[0].sql, /'farmer'/);
    assert.equal(captured[0].values[1], 'farmer@example.np');
    assert.notEqual(captured[0].values[3], 'a strong passphrase 2048');
    assert.equal(captured[1].values[2], hashSessionToken(result.sessionToken));
    assert.notEqual(captured[1].values[2], result.sessionToken);
});
