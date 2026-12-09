'use strict';

const { buildDiagnosisPayload, createAiHandler } = require('../../server/ai');
const { validateDiagnosisPayload } = require('../../server/validation');

module.exports = createAiHandler({
    endpoint: '/api/diagnose',
    limit: 4,
    maxBodyBytes: 4.5 * 1024 * 1024,
    validate: validateDiagnosisPayload,
    buildPayload: buildDiagnosisPayload
});

module.exports.config = {
    api: { bodyParser: { sizeLimit: '4.5mb' } }
};
