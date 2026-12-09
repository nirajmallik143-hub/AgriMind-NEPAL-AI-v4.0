'use strict';

const { buildAssistantPayload, createAiHandler } = require('../../server/ai');
const { validateAssistantPayload } = require('../../server/validation');

module.exports = createAiHandler({
    endpoint: '/api/assistant',
    limit: 12,
    maxBodyBytes: 32 * 1024,
    validate: validateAssistantPayload,
    buildPayload: buildAssistantPayload
});

module.exports.config = {
    api: { bodyParser: { sizeLimit: '32kb' } }
};
