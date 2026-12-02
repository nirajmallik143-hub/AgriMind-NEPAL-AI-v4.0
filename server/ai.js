'use strict';

const {
    consumeRateLimit,
    isSameOrigin,
    readJsonBody,
    sendJson,
    setCommonHeaders
} = require('./http');
const { createAuthService, readSessionToken } = require('./auth');
const database = require('./db');
const { handleApiError } = require('./api-utils');
const { createUserRateLimiter } = require('./user-rate-limiter');

const defaultAuthService = createAuthService(database);
const defaultRateLimiter = createUserRateLimiter(database);

const REGION_LABELS = {
    terai: 'Terai plains of Nepal',
    midhills: 'Mid-Hills of Nepal, including Kavre and Kaski',
    himalaya: 'High Himalaya of Nepal'
};

const AGRONOMY_SAFETY_INSTRUCTIONS = [
    'You are an informational agriculture assistant for farmers in Nepal, not a licensed local agronomist.',
    'Do not claim certainty. Separate observations, possibilities, and recommendations; clearly state when evidence is insufficient.',
    'Explain the evidence and limitations behind advice. Use a qualitative confidence label only when justified, and never invent a numeric confidence score.',
    'For crop disease or pest concerns, provide a differential rather than a confirmed diagnosis unless reliable evidence is explicitly supplied. Ask for missing details and recommend a local agriculture expert for uncertain, severe, spreading, or high-impact cases.',
    'You may discuss concerns such as potato blight, maize pests, paddy blast, and cardamom diseases as possible topics, but do not claim these are present without sufficient evidence. Ask about crop stage, symptom pattern, recent weather, and affected area when relevant.',
    'Never invent live weather, market prices, subsidy rules, citations, sensor readings, or device status. You have no live data tools; state that limitation when relevant.',
    'Do not provide pesticide or fertilizer product dosages, mixing instructions, or unsafe chemical directions. Refer users to the registered product label and local agriculture experts. Include relevant safety and protective-equipment cautions.',
    'Irrigation advice is informational only. Never claim to control or have controlled a pump, valve, drone, or other hardware.',
    'Answer concisely in the requested language: English for en and clear Nepali (Devanagari) for ne.'
].join(' ');

function buildAssistantPayload(input) {
    const history = input.history.map(item => ({
        role: item.role,
        parts: [{ text: item.text }]
    }));
    history.push({
        role: 'user',
        parts: [{ text: input.message }]
    });

    return {
        contents: history,
        systemInstruction: {
            parts: [{
                text: `${AGRONOMY_SAFETY_INSTRUCTIONS} Farmer-selected region: ${REGION_LABELS[input.region]}. This region label is not a verified farm location or sensor observation.`
            }]
        },
        generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 900
        }
    };
}

function buildDiagnosisPayload(input) {
    return {
        contents: [{
            role: 'user',
            parts: [
                {
                    text: [
                        `Review this farmer-uploaded crop image from the ${REGION_LABELS[input.region]}.`,
                        'Describe only visible evidence. Do not present a disease, pest, or nutrient issue as confirmed from the image alone.',
                        'If the image is unclear or evidence is insufficient, say so and ask for useful additional observations.',
                        'Give cautious possible explanations, low-risk next checks, and when to contact a local agriculture expert.',
                        'Do not prescribe chemical doses or claim that treatment is guaranteed.'
                    ].join(' ')
                },
                {
                    inlineData: {
                        mimeType: input.mimeType,
                        data: input.imageBase64
                    }
                }
            ]
        }],
        systemInstruction: {
            parts: [{
                text: `${AGRONOMY_SAFETY_INSTRUCTIONS} This image is not a verified diagnosis and may not show enough detail to distinguish similar crop problems.`
            }]
        },
        generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 900
        }
    };
}

async function requestGemini(payload) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        const error = new Error('Gemini is not configured.');
        error.code = 'AI_NOT_CONFIGURED';
        throw error;
    }

    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    if (!/^[a-zA-Z0-9._-]{1,80}$/.test(model)) {
        const error = new Error('Gemini model configuration is invalid.');
        error.code = 'AI_CONFIGURATION_INVALID';
        throw error;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey
                },
                body: JSON.stringify(payload),
                signal: controller.signal
            }
        );
        if (!response.ok) {
            const error = new Error('Gemini returned a non-success status.');
            error.code = 'AI_UPSTREAM_ERROR';
            throw error;
        }

        const data = await response.json();
        const answer = data?.candidates?.[0]?.content?.parts
            ?.map(part => typeof part.text === 'string' ? part.text : '')
            .filter(Boolean)
            .join('\n')
            .trim();
        if (!answer) {
            const error = new Error('Gemini returned no text.');
            error.code = 'AI_EMPTY_RESPONSE';
            throw error;
        }
        return answer.slice(0, 6000);
    } finally {
        clearTimeout(timeout);
    }
}

function createAiHandler({
    endpoint,
    limit,
    maxBodyBytes,
    validate,
    buildPayload,
    authService = defaultAuthService,
    rateLimiter = defaultRateLimiter
}) {
    return async function aiHandler(req, res) {
        setCommonHeaders(res);
        if (req.method !== 'POST') {
            return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Use POST for this endpoint.' }, { Allow: 'POST' });
        }
        if (!isSameOrigin(req)) {
            return sendJson(res, 403, { error: 'ORIGIN_NOT_ALLOWED', message: 'Cross-origin requests are not allowed.' });
        }

        const localRateLimit = consumeRateLimit(req, limit * 2, 60_000, Date.now(), `${endpoint}:local`);
        if (!localRateLimit.allowed) {
            return sendJson(
                res,
                429,
                { error: 'RATE_LIMITED', message: 'Too many requests. Please wait and try again.' },
                { 'Retry-After': String(localRateLimit.retryAfter) }
            );
        }

        const parsed = readJsonBody(req, maxBodyBytes);
        if (!parsed.ok) return sendJson(res, parsed.status, { error: 'INVALID_REQUEST', message: parsed.message });

        const validation = validate(parsed.value);
        if (!validation.ok) {
            return sendJson(res, 400, { error: 'INVALID_INPUT', message: validation.message });
        }
        if (!process.env.GEMINI_API_KEY) {
            return sendJson(res, 503, {
                error: 'AI_NOT_CONFIGURED',
                message: 'AI service is not configured. Set GEMINI_API_KEY on the server.'
            });
        }
        if (process.env.AI_PUBLIC_ENABLED !== 'true') {
            return sendJson(res, 503, {
                error: 'AI_PUBLIC_ACCESS_DISABLED',
                message: 'AI requests are disabled until public access has been reviewed and explicitly enabled.'
            });
        }

        let user;
        try {
            user = await authService.currentUser(readSessionToken(req));
        } catch (error) {
            return handleApiError(res, error, 'ai_authentication_failed');
        }
        if (!user) {
            return sendJson(res, 401, {
                error: 'AUTHENTICATION_REQUIRED',
                message: 'Sign in to use the AI agriculture assistant.'
            });
        }

        let userRateLimit;
        try {
            userRateLimit = await rateLimiter.consume(user.id, endpoint, limit);
        } catch (error) {
            return handleApiError(res, error, 'ai_rate_limit_failed');
        }
        if (!userRateLimit || typeof userRateLimit.allowed !== 'boolean' ||
            !Number.isSafeInteger(userRateLimit.retryAfter) || userRateLimit.retryAfter < 0) {
            return handleApiError(res, new Error('Rate limiter returned an invalid decision.'), 'ai_rate_limit_failed');
        }
        if (!userRateLimit.allowed) {
            return sendJson(
                res,
                429,
                { error: 'RATE_LIMITED', message: 'Too many requests. Please wait and try again.' },
                { 'Retry-After': String(Math.max(1, userRateLimit.retryAfter)) }
            );
        }

        try {
            const answer = await requestGemini(buildPayload(validation.value));
            return sendJson(res, 200, {
                answer,
                disclaimer: 'AI-generated information can be wrong. This is not a confirmed diagnosis or a device command.'
            });
        } catch (error) {
            const code = error?.code || 'AI_UPSTREAM_ERROR';
            console.error(JSON.stringify({ event: 'ai_request_failed', endpoint, code }));
            if (code === 'AI_CONFIGURATION_INVALID') {
                return sendJson(res, 500, { error: 'AI_CONFIGURATION_INVALID', message: 'AI service configuration is invalid.' });
            }
            return sendJson(res, 502, {
                error: 'AI_UNAVAILABLE',
                message: 'The AI service is temporarily unavailable. No diagnosis or farm action has been confirmed.'
            });
        }
    };
}

module.exports = {
    AGRONOMY_SAFETY_INSTRUCTIONS,
    buildAssistantPayload,
    buildDiagnosisPayload,
    createAiHandler
};
