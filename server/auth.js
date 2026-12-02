'use strict';

const {
    createHash,
    randomBytes,
    randomUUID,
    scrypt: scryptCallback,
    timingSafeEqual
} = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(scryptCallback);
const SESSION_COOKIE_NAME = 'agrimind_session';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const PASSWORD_KEY_LENGTH = 64;
const PASSWORD_SALT_BYTES = 16;
const PASSWORD_SCRYPT_OPTIONS = { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const DUMMY_SALT = Buffer.from('agrimind-dummy!!');

function publicUser(row) {
    return {
        id: row.id,
        name: row.full_name,
        email: row.email,
        role: row.role
    };
}

async function hashPassword(password) {
    const salt = randomBytes(PASSWORD_SALT_BYTES);
    const derived = await scrypt(password, salt, PASSWORD_KEY_LENGTH, PASSWORD_SCRYPT_OPTIONS);
    return `scrypt$16384$8$1$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

function decodeBase64Url(value) {
    const decoded = Buffer.from(value, 'base64url');
    return decoded.toString('base64url') === value ? decoded : null;
}

async function verifyPassword(password, encodedHash) {
    const parts = typeof encodedHash === 'string' ? encodedHash.split('$') : [];
    const salt = parts.length === 6 && parts[0] === 'scrypt' &&
        parts[1] === '16384' && parts[2] === '8' && parts[3] === '1'
        ? decodeBase64Url(parts[4])
        : null;
    const expected = salt && salt.length === PASSWORD_SALT_BYTES
        ? decodeBase64Url(parts[5])
        : null;
    const validHash = Boolean(expected && expected.length === PASSWORD_KEY_LENGTH);
    const derived = await scrypt(
        password,
        validHash ? salt : DUMMY_SALT,
        PASSWORD_KEY_LENGTH,
        PASSWORD_SCRYPT_OPTIONS
    );
    const matches = timingSafeEqual(derived, validHash ? expected : Buffer.alloc(PASSWORD_KEY_LENGTH));
    return validHash && matches;
}

function createSessionToken() {
    return randomBytes(32).toString('base64url');
}

function hashSessionToken(token) {
    return createHash('sha256').update(token, 'utf8').digest('hex');
}

function readSessionToken(req) {
    const cookieHeader = req.headers?.cookie;
    if (typeof cookieHeader !== 'string') return null;
    const matches = cookieHeader.split(';')
        .map(part => part.trim())
        .filter(part => part.startsWith(`${SESSION_COOKIE_NAME}=`));
    if (matches.length !== 1) return null;
    const token = matches[0].slice(SESSION_COOKIE_NAME.length + 1);
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function sessionCookie(token, req) {
    const forwardedProto = req.headers?.['x-forwarded-proto'];
    const isHttps = process.env.NODE_ENV === 'production' ||
        req.socket?.encrypted === true ||
        (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https');
    return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${isHttps ? '; Secure' : ''}`;
}

function expiredSessionCookie(req) {
    const secure = sessionCookie('', req).includes('; Secure');
    return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure ? '; Secure' : ''}`;
}

function createAuthService(database) {
    async function register({ name, email, password }) {
        const id = randomUUID();
        const token = createSessionToken();
        const passwordHash = await hashPassword(password);
        const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
        const normalizedEmail = email.trim().toLowerCase();
        const normalizedName = name.trim();

        await database.withTransaction(async client => {
            await client.query(
                `INSERT INTO users (id, email, full_name, password_hash, role)
                 VALUES ($1, $2, $3, $4, 'farmer')`,
                [id, normalizedEmail, normalizedName, passwordHash]
            );
            await client.query(
                `INSERT INTO auth_sessions (id, user_id, token_hash, expires_at)
                 VALUES ($1, $2, $3, $4)`,
                [randomUUID(), id, hashSessionToken(token), expiresAt]
            );
            await client.query(
                `INSERT INTO audit_logs (id, actor_user_id, action, resource_type, resource_id, details)
                 VALUES ($1, $2, 'account.registered', 'user', $2, $3::jsonb)`,
                [randomUUID(), id, JSON.stringify({ role: 'farmer' })]
            );
        });

        return {
            user: { id, name: normalizedName, email: normalizedEmail, role: 'farmer' },
            sessionToken: token
        };
    }

    async function login({ email, password }) {
        const normalizedEmail = email.trim().toLowerCase();
        const result = await database.query(
            `SELECT id, email, full_name, password_hash, role, disabled_at
             FROM users WHERE email = $1 LIMIT 1`,
            [normalizedEmail]
        );
        const row = result.rows[0];
        const passwordMatches = await verifyPassword(password, row?.password_hash);
        if (!row || !passwordMatches || row.disabled_at) return null;

        const token = createSessionToken();
        const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
        await database.withTransaction(async client => {
            await client.query('DELETE FROM auth_sessions WHERE expires_at <= now()');
            await client.query(
                `INSERT INTO auth_sessions (id, user_id, token_hash, expires_at)
                 VALUES ($1, $2, $3, $4)`,
                [randomUUID(), row.id, hashSessionToken(token), expiresAt]
            );
            await client.query(
                `INSERT INTO audit_logs (id, actor_user_id, action, resource_type, resource_id)
                 VALUES ($1, $2, 'account.login', 'user', $2)`,
                [randomUUID(), row.id]
            );
        });

        return { user: publicUser(row), sessionToken: token };
    }

    async function currentUser(token) {
        if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
        const result = await database.query(
            `SELECT u.id, u.email, u.full_name, u.role
             FROM auth_sessions s
             JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = $1 AND s.expires_at > now() AND u.disabled_at IS NULL
             LIMIT 1`,
            [hashSessionToken(token)]
        );
        return result.rows[0] ? publicUser(result.rows[0]) : null;
    }

    async function logout(token) {
        if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return;
        await database.withTransaction(async client => {
            const result = await client.query(
                `DELETE FROM auth_sessions WHERE token_hash = $1 RETURNING user_id`,
                [hashSessionToken(token)]
            );
            if (result.rows[0]) {
                await client.query(
                    `INSERT INTO audit_logs (id, actor_user_id, action, resource_type, resource_id)
                     VALUES ($1, $2, 'account.logout', 'user', $2)`,
                    [randomUUID(), result.rows[0].user_id]
                );
            }
        });
    }

    return { currentUser, login, logout, register };
}

module.exports = {
    SESSION_COOKIE_NAME,
    SESSION_TTL_SECONDS,
    createAuthService,
    createSessionToken,
    expiredSessionCookie,
    hashPassword,
    hashSessionToken,
    publicUser,
    readSessionToken,
    sessionCookie,
    verifyPassword
};
