'use strict';

const REGIONS = new Set(['terai', 'midhills', 'himalaya']);
const LANGUAGES = new Set(['en', 'ne']);
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_MESSAGE_LENGTH = 2000;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_HISTORY_ITEMS = 8;

function invalid(message) {
    return { ok: false, message };
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateRegion(region) {
    return typeof region === 'string' && REGIONS.has(region);
}

function validateAssistantPayload(body) {
    if (!isRecord(body)) return invalid('Expected a JSON object.');

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const language = body.language;
    const region = body.region;
    const history = body.history === undefined ? [] : body.history;

    if (message.length < 1 || message.length > MAX_MESSAGE_LENGTH) {
        return invalid(`Message must be between 1 and ${MAX_MESSAGE_LENGTH} characters.`);
    }
    if (!LANGUAGES.has(language)) return invalid('Language must be en or ne.');
    if (!validateRegion(region)) return invalid('Select a supported Nepal agro-ecological region.');
    if (!Array.isArray(history) || history.length > MAX_HISTORY_ITEMS) {
        return invalid(`History must contain no more than ${MAX_HISTORY_ITEMS} messages.`);
    }

    const normalizedHistory = [];
    for (const item of history) {
        if (!isRecord(item) || !['user', 'model'].includes(item.role) || typeof item.text !== 'string') {
            return invalid('Conversation history contains an invalid message.');
        }
        const text = item.text.trim();
        if (text.length < 1 || text.length > MAX_MESSAGE_LENGTH) {
            return invalid('Conversation history messages must be 1–2,000 characters.');
        }
        normalizedHistory.push({ role: item.role, text });
    }

    return {
        ok: true,
        value: { message, language, region, history: normalizedHistory }
    };
}

function hasExpectedImageSignature(mimeType, bytes) {
    if (mimeType === 'image/jpeg') {
        return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    }
    if (mimeType === 'image/png') {
        return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    }
    if (mimeType === 'image/webp') {
        return bytes.length >= 12 &&
            bytes.toString('ascii', 0, 4) === 'RIFF' &&
            bytes.toString('ascii', 8, 12) === 'WEBP';
    }
    return false;
}

function validateDiagnosisPayload(body) {
    if (!isRecord(body)) return invalid('Expected a JSON object.');
    if (!validateRegion(body.region)) return invalid('Select a supported Nepal agro-ecological region.');
    if (!LANGUAGES.has(body.language)) return invalid('Language must be en or ne.');
    if (typeof body.mimeType !== 'string' || !IMAGE_TYPES.has(body.mimeType)) {
        return invalid('Only JPEG, PNG, and WebP images are supported.');
    }

    const imageBase64 = body.imageBase64;
    const maxBase64Length = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
    if (typeof imageBase64 !== 'string' || imageBase64.length < 4 || imageBase64.length > maxBase64Length) {
        return invalid('Image must be non-empty and no larger than 3 MB.');
    }
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(imageBase64)) {
        return invalid('Image data is not valid base64.');
    }

    const image = Buffer.from(imageBase64, 'base64');
    if (image.length === 0 || image.length > MAX_IMAGE_BYTES || image.toString('base64') !== imageBase64) {
        return invalid('Image data is invalid or exceeds the 3 MB limit.');
    }
    if (!hasExpectedImageSignature(body.mimeType, image)) {
        return invalid('Image content does not match its declared format.');
    }

    return {
        ok: true,
        value: {
            imageBase64,
            mimeType: body.mimeType,
            region: body.region,
            language: body.language
        }
    };
}

module.exports = {
    MAX_IMAGE_BYTES,
    MAX_MESSAGE_LENGTH,
    validateAssistantPayload,
    validateDiagnosisPayload
};
