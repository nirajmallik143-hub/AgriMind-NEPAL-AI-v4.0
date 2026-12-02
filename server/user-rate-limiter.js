'use strict';

const USER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SCOPE_PATTERN = /^\/api\/[a-z0-9][a-z0-9/-]{0,72}$/;

function toTimestamp(value) {
    const timestamp = value instanceof Date ? value.getTime() : Date.parse(value);
    if (!Number.isFinite(timestamp)) throw new Error('Rate-limit storage returned an invalid timestamp.');
    return timestamp;
}

function requireUpdatedRow(result) {
    if (!result.rows?.length) throw new Error('Rate-limit bucket was not updated.');
}

function createUserRateLimiter(database) {
    if (!database || typeof database.withTransaction !== 'function') {
        throw new TypeError('A transactional database adapter is required.');
    }

    async function consume(userId, scope, limit, windowMs = 60_000) {
        if (typeof userId !== 'string' || !USER_ID_PATTERN.test(userId)) {
            throw new TypeError('A valid user ID is required for account rate limits.');
        }
        if (typeof scope !== 'string' || !SCOPE_PATTERN.test(scope)) {
            throw new TypeError('A valid API scope is required for account rate limits.');
        }
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10_000) {
            throw new TypeError('Rate-limit maximum must be a positive bounded integer.');
        }
        if (!Number.isSafeInteger(windowMs) || windowMs < 1_000 || windowMs > 86_400_000) {
            throw new TypeError('Rate-limit window must be between one second and one day.');
        }

        return database.withTransaction(async client => {
            await client.query(`
                INSERT INTO api_user_rate_limits (
                    user_id, scope, window_started_at, request_count, reset_at
                )
                VALUES ($1, $2, transaction_timestamp(), 0, transaction_timestamp())
                ON CONFLICT (user_id, scope) DO NOTHING
            `, [userId, scope]);

            const result = await client.query(`
                SELECT request_count, reset_at, transaction_timestamp() AS now
                FROM api_user_rate_limits
                WHERE user_id = $1 AND scope = $2
                FOR UPDATE
            `, [userId, scope]);
            const row = result.rows?.[0];
            if (!row || !Number.isSafeInteger(row.request_count) || row.request_count < 0) {
                throw new Error('Rate-limit bucket is missing or invalid.');
            }

            const now = toTimestamp(row.now);
            const resetAt = toTimestamp(row.reset_at);
            if (resetAt <= now) {
                const reset = await client.query(`
                    UPDATE api_user_rate_limits
                    SET window_started_at = $3::timestamptz,
                        request_count = 1,
                        reset_at = $3::timestamptz + ($4::double precision * interval '1 millisecond')
                    WHERE user_id = $1 AND scope = $2
                    RETURNING request_count
                `, [userId, scope, row.now, windowMs]);
                requireUpdatedRow(reset);
                return { allowed: true, retryAfter: 0 };
            }

            if (row.request_count >= limit) {
                return {
                    allowed: false,
                    retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000))
                };
            }

            const incremented = await client.query(`
                UPDATE api_user_rate_limits
                SET request_count = request_count + 1
                WHERE user_id = $1 AND scope = $2
                RETURNING request_count
            `, [userId, scope]);
            requireUpdatedRow(incremented);
            return { allowed: true, retryAfter: 0 };
        });
    }

    return { consume };
}

module.exports = { createUserRateLimiter };
