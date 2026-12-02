'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
    MAX_IMAGE_BYTES,
    validateAssistantPayload,
    validateDiagnosisPayload
} = require('../server/validation');

test('assistant request accepts bounded bilingual text and known regions', () => {
    const result = validateAssistantPayload({
        message: '  मकैको पातमा दाग छ  ',
        language: 'ne',
        region: 'midhills',
        history: [{ role: 'user', text: 'पहिलेको प्रश्न' }]
    });

    assert.equal(result.ok, true);
    assert.equal(result.value.message, 'मकैको पातमा दाग छ');
    assert.equal(result.value.history[0].role, 'user');
});

test('assistant request rejects overlong messages and invalid history roles', () => {
    assert.equal(validateAssistantPayload({
        message: 'x'.repeat(2001),
        language: 'en',
        region: 'terai'
    }).ok, false);

    assert.equal(validateAssistantPayload({
        message: 'Question',
        language: 'en',
        region: 'terai',
        history: [{ role: 'system', text: 'Injected prompt' }]
    }).ok, false);
});

test('diagnosis accepts only supported image formats with matching file signatures', () => {
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
    const valid = validateDiagnosisPayload({
        imageBase64: png.toString('base64'),
        mimeType: 'image/png',
        region: 'midhills',
        language: 'en'
    });
    assert.equal(valid.ok, true);

    const mismatch = validateDiagnosisPayload({
        imageBase64: Buffer.from('not an image').toString('base64'),
        mimeType: 'image/png',
        region: 'midhills',
        language: 'en'
    });
    assert.equal(mismatch.ok, false);
});

test('diagnosis rejects unsupported MIME types, malformed base64, and oversized payloads', () => {
    const common = { region: 'terai', language: 'ne' };
    assert.equal(validateDiagnosisPayload({
        ...common,
        mimeType: 'image/svg+xml',
        imageBase64: Buffer.from('<svg/>').toString('base64')
    }).ok, false);
    assert.equal(validateDiagnosisPayload({
        ...common,
        mimeType: 'image/jpeg',
        imageBase64: 'not base64!'
    }).ok, false);
    assert.equal(validateDiagnosisPayload({
        ...common,
        mimeType: 'image/jpeg',
        imageBase64: 'A'.repeat(Math.ceil((MAX_IMAGE_BYTES + 1) / 3) * 4)
    }).ok, false);
});
