'use strict';

const { isRecord } = require('./validation-utils');

function validateEmail(value) {
    if (typeof value !== 'string') return null;
    const email = value.trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
    return email;
}

function validateRegistrationPayload(body) {
    if (!isRecord(body)) return { ok: false, message: 'Expected a JSON object.' };
    if (Object.keys(body).some(key => !['name', 'email', 'password'].includes(key))) {
        return { ok: false, message: 'Only name, email, and password are accepted; account roles are assigned by an administrator.' };
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = validateEmail(body.email);
    const password = body.password;
    if (name.length < 2 || name.length > 80 || /[\u0000-\u001f\u007f]/u.test(name)) {
        return { ok: false, message: 'Name must be 2–80 characters and contain no control characters.' };
    }
    if (!email) return { ok: false, message: 'Enter a valid email address.' };
    if (typeof password !== 'string' || [...password].length < 12 ||
        [...password].length > 128 || Buffer.byteLength(password, 'utf8') > 512) {
        return { ok: false, message: 'Password must be 12–128 characters.' };
    }
    return { ok: true, value: { name, email, password } };
}

function validateLoginPayload(body) {
    if (!isRecord(body)) return { ok: false, message: 'Expected a JSON object.' };
    if (Object.keys(body).some(key => !['email', 'password'].includes(key))) {
        return { ok: false, message: 'Only email and password are accepted.' };
    }
    const email = validateEmail(body.email);
    if (!email || typeof body.password !== 'string' || body.password.length < 1 ||
        body.password.length > 128 || Buffer.byteLength(body.password, 'utf8') > 512) {
        return { ok: false, message: 'Email or password is invalid.' };
    }
    return { ok: true, value: { email, password: body.password } };
}

module.exports = { validateLoginPayload, validateRegistrationPayload };
