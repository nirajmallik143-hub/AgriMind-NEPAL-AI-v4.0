'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createUserRateLimiter } = require('../server/user-rate-limiter');

const userId = '4c71a58f-fb50-4a56-9b5b-2b3455b7cd55';
const scope = '/api/assistant';
const windowMs = 60_000;

function makeDatabase(now) {
    const buckets = new Map();
    const statements = [];
    const keyFor = (id, route) => `${id}:${route}`;
    const client = {
        async query(sql, values) {
            statements.push(sql);
            const key = keyFor(values[0], values[1]);
            if (sql.includes('INSERT INTO api_user_rate_limits')) {
                if (!buckets.has(key)) {
                    buckets.set(key, {
                        requestCount: 0,
                        windowStartedAt: new Date(now),
                        resetAt: new Date(now)
                    });
                }
                return { rowCount: 1, rows: [] };
            }
            if (sql.includes('SELECT request_count')) {
                const bucket = buckets.get(key);
                return {
                    rowCount: bucket ? 1 : 0,
                    rows: bucket ? [{
                        request_count: bucket.requestCount,
                        reset_at: bucket.resetAt,
                        now: new Date(now)
                    }] : []
                };
            }
            if (sql.includes('SET window_started_at')) {
                const bucket = buckets.get(key);
                bucket.windowStartedAt = new Date(values[2]);
                bucket.requestCount = 1;
                bucket.resetAt = new Date(new Date(values[2]).getTime() + values[3]);
                return { rowCount: 1, rows: [{ request_count: 1 }] };
            }
            if (sql.includes('SET request_count = request_count + 1')) {
                const bucket = buckets.get(key);
                bucket.requestCount += 1;
                return { rowCount: 1, rows: [{ request_count: bucket.requestCount }] };
            }
            throw new Error('Unexpected SQL in rate-limit test.');
        }
    };

    return {
        buckets,
        statements,
        withTransaction: callback => callback(client)
    };
}

test('account rate limits atomically allow the configured quota and reject the next request', async () => {
    const now = new Date('2026-12-02T20:00:00.000Z');
    const database = makeDatabase(now);
    const rateLimiter = createUserRateLimiter(database);

    assert.deepEqual(await rateLimiter.consume(userId, scope, 2, windowMs), { allowed: true, retryAfter: 0 });
    assert.deepEqual(await rateLimiter.consume(userId, scope, 2, windowMs), { allowed: true, retryAfter: 0 });
    assert.deepEqual(await rateLimiter.consume(userId, scope, 2, windowMs), { allowed: false, retryAfter: 60 });
    assert.equal(database.buckets.get(`${userId}:${scope}`).requestCount, 2);
    assert.ok(database.statements.some(sql => sql.includes('ON CONFLICT (user_id, scope) DO NOTHING')));
    assert.ok(database.statements.some(sql => sql.includes('FOR UPDATE')));
});

test('account rate limits reset an expired window using the database timestamp', async () => {
    const now = new Date('2026-12-02T20:00:00.000Z');
    const database = makeDatabase(now);
    database.buckets.set(`${userId}:${scope}`, {
        requestCount: 9,
        windowStartedAt: new Date(now.getTime() - 61_000),
        resetAt: new Date(now.getTime() - 1_000)
    });
    const rateLimiter = createUserRateLimiter(database);

    assert.deepEqual(await rateLimiter.consume(userId, scope, 2, windowMs), { allowed: true, retryAfter: 0 });
    const bucket = database.buckets.get(`${userId}:${scope}`);
    assert.equal(bucket.requestCount, 1);
    assert.equal(bucket.resetAt.getTime(), now.getTime() + windowMs);
});

test('account rate limits reject invalid identities and policies', async () => {
    const rateLimiter = createUserRateLimiter(makeDatabase(new Date()));
    await assert.rejects(() => rateLimiter.consume('not-a-uuid', scope, 2), TypeError);
    await assert.rejects(() => rateLimiter.consume(userId, 'user-controlled-scope', 2), TypeError);
    await assert.rejects(() => rateLimiter.consume(userId, scope, 0), TypeError);
    await assert.rejects(() => rateLimiter.consume(userId, scope, 2, 100), TypeError);
});
