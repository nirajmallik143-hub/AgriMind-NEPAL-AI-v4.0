'use strict';

const { createHash } = require('node:crypto');

const rateLimitBuckets = new Map();

function setCommonHeaders(res) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
}

function sendJson(res, status, payload, headers = {}) {
    res.statusCode = status;
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    res.end(JSON.stringify(payload));
}

function isSameOrigin(req) {
    if (req.headers['sec-fetch-site'] === 'cross-site') return false;
    const origin = req.headers.origin;
    if (!origin) return true;

    const host = req.headers.host;
    if (typeof host !== 'string' || !host) return false;
    const forwardedProto = req.headers['x-forwarded-proto'];
    const protocol = typeof forwardedProto === 'string'
        ? forwardedProto.split(',')[0].trim()
        : (req.socket?.encrypted ? 'https' : 'http');

    try {
        const parsedOrigin = new URL(origin);
        return parsedOrigin.host.toLowerCase() === host.toLowerCase() &&
            parsedOrigin.protocol === `${protocol}:`;
    } catch {
        return false;
    }
}

function readJsonBody(req, maxBytes) {
    const contentType = req.headers['content-type'] || '';
    if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
        return { ok: false, status: 415, message: 'Content-Type must be application/json.' };
    }

    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        return { ok: false, status: 413, message: 'Request body is too large.' };
    }

    let body = req.body;
    if (Buffer.isBuffer(body)) body = body.toString('utf8');
    if (typeof body === 'string') {
        try {
            body = JSON.parse(body);
        } catch {
            return { ok: false, status: 400, message: 'Request body must be valid JSON.' };
        }
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        return { ok: false, status: 400, message: 'Request body must be a JSON object.' };
    }

    const bodySize = Buffer.byteLength(JSON.stringify(body));
    if (bodySize > maxBytes) {
        return { ok: false, status: 413, message: 'Request body is too large.' };
    }
    return { ok: true, value: body };
}

function getClientKey(req) {
    const forwarded = req.headers['x-forwarded-for'];
    const address = typeof forwarded === 'string' && forwarded
        ? forwarded.split(',')[0].trim()
        : (req.socket?.remoteAddress || 'unknown');
    return createHash('sha256').update(address).digest('hex');
}

function consumeRateLimit(req, limit = 10, windowMs = 60_000, now = Date.now(), scope = 'default') {
    if (rateLimitBuckets.size > 5000) {
        for (const [key, bucket] of rateLimitBuckets) {
            if (bucket.resetAt <= now) rateLimitBuckets.delete(key);
        }
    }

    const key = `${scope}:${getClientKey(req)}`;
    const current = rateLimitBuckets.get(key);
    if (!current || current.resetAt <= now) {
        rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
        return { allowed: true, retryAfter: 0 };
    }
    if (current.count >= limit) {
        return { allowed: false, retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
    }

    current.count += 1;
    return { allowed: true, retryAfter: 0 };
}

module.exports = { consumeRateLimit, isSameOrigin, readJsonBody, sendJson, setCommonHeaders };
