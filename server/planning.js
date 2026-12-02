'use strict';

const CROPS = new Set(['potato', 'maize', 'paddy', 'cardamom', 'other']);
const GROWTH_STAGES = new Set(['establishment', 'vegetative', 'flowering', 'fruiting', 'maturity']);

function isFiniteInRange(value, min, max) {
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function invalid(message) {
    return { ok: false, message };
}

function validateIrrigationInput(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid('Expected a JSON object.');
    if (!CROPS.has(body.crop)) return invalid('Choose a supported crop.');
    if (!GROWTH_STAGES.has(body.growthStage)) return invalid('Choose a supported crop growth stage.');

    const numericInputs = [
        ['soilMoisturePct', 0, 100],
        ['targetMoisturePct', 0, 100],
        ['rootZoneAvailableWaterMm', 1, 500],
        ['effectiveRainNext24hMm', 0, 500],
        ['fieldAreaM2', 1, 1_000_000],
        ['deliveryEfficiencyPct', 1, 100],
        ['availableWaterLiters', 0, 1_000_000_000]
    ];
    for (const [field, min, max] of numericInputs) {
        if (!isFiniteInRange(body[field], min, max)) {
            return invalid(`${field} must be a number between ${min} and ${max}.`);
        }
    }
    return { ok: true, value: Object.fromEntries(numericInputs.map(([field]) => [field, body[field]]).concat([
        ['crop', body.crop],
        ['growthStage', body.growthStage]
    ])) };
}

function validateYieldInput(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid('Expected a JSON object.');
    if (!CROPS.has(body.crop)) return invalid('Choose a supported crop.');
    const season = typeof body.season === 'string' ? body.season.trim() : '';
    const source = typeof body.source === 'string' ? body.source.trim() : '';
    if (season.length < 1 || season.length > 80) return invalid('Season must be 1–80 characters.');
    if (source.length < 3 || source.length > 200) return invalid('Provide the source or basis for the yield inputs.');

    const numericInputs = [
        ['fieldAreaM2', 1, 1_000_000],
        ['lowYieldKgPerHa', 0, 100_000],
        ['expectedYieldKgPerHa', 0, 100_000],
        ['highYieldKgPerHa', 0, 100_000]
    ];
    for (const [field, min, max] of numericInputs) {
        if (!isFiniteInRange(body[field], min, max)) {
            return invalid(`${field} must be a number between ${min} and ${max}.`);
        }
    }
    if (body.lowYieldKgPerHa > body.expectedYieldKgPerHa ||
        body.expectedYieldKgPerHa > body.highYieldKgPerHa) {
        return invalid('Yield values must be ordered low, expected, then high.');
    }
    return {
        ok: true,
        value: {
            crop: body.crop,
            season,
            source,
            fieldAreaM2: body.fieldAreaM2,
            lowYieldKgPerHa: body.lowYieldKgPerHa,
            expectedYieldKgPerHa: body.expectedYieldKgPerHa,
            highYieldKgPerHa: body.highYieldKgPerHa
        }
    };
}

function round(value) {
    return Math.round((value + Number.EPSILON) * 10) / 10;
}

function calculateIrrigationPlan(input) {
    const soilDeficitMm = Math.max(0, input.targetMoisturePct - input.soilMoisturePct) / 100 *
        input.rootZoneAvailableWaterMm;
    const netIrrigationMm = Math.max(0, soilDeficitMm - input.effectiveRainNext24hMm);
    const netWaterLiters = netIrrigationMm * input.fieldAreaM2;
    const grossWaterLiters = netWaterLiters / (input.deliveryEfficiencyPct / 100);
    const status = netIrrigationMm === 0
        ? 'no_irrigation_indicated'
        : input.availableWaterLiters < grossWaterLiters
            ? 'insufficient_water'
            : 'planning_only';

    return {
        status,
        crop: input.crop,
        growthStage: input.growthStage,
        estimates: {
            soilDeficitMm: round(soilDeficitMm),
            effectiveRainNext24hMm: input.effectiveRainNext24hMm,
            netIrrigationMm: round(netIrrigationMm),
            estimatedGrossWaterLiters: round(grossWaterLiters),
            waterAvailabilitySufficient: input.availableWaterLiters >= grossWaterLiters
        },
        formula: 'max(0, ((target available-water fraction % - measured available-water fraction %) / 100 × plant-available root-zone water capacity mm) - effective rain mm); 1 mm over 1 m² = 1 L; gross volume divides by delivery efficiency.',
        assumptions: [
            'The measured and target percentages are fractions of plant-available root-zone water capacity, not generic volumetric water content. Convert or calibrate sensor readings before entering them.',
            'The crop-stage target, root-zone available-water capacity, effective rainfall, and delivery efficiency are farmer- or agronomist-supplied inputs.',
            'The calculation is an estimate, not a locally calibrated crop model or a guarantee of crop water need.',
            'Validate soil and weather inputs before acting; this response does not use a sensor unless its value is entered by the operator.'
        ],
        safety: {
            hardwareCommandSent: false,
            operatorConfirmationRequired: true,
            physicalActuationEnabled: false
        }
    };
}

function calculateYieldScenario(input) {
    const hectares = input.fieldAreaM2 / 10_000;
    return {
        type: 'user-supplied scenario projection',
        crop: input.crop,
        season: input.season,
        source: input.source,
        fieldAreaM2: input.fieldAreaM2,
        estimatesKg: {
            low: round(input.lowYieldKgPerHa * hectares),
            expected: round(input.expectedYieldKgPerHa * hectares),
            high: round(input.highYieldKgPerHa * hectares)
        },
        baselineKgPerHa: {
            low: input.lowYieldKgPerHa,
            expected: input.expectedYieldKgPerHa,
            high: input.highYieldKgPerHa
        },
        assumptions: [
            'This scales user-supplied per-hectare estimates to the entered field area; it is not an independently trained or validated yield forecast.',
            'The range is only as reliable as the source, season, variety, management, and field measurements supplied.',
            'Do not treat any value as guaranteed production.'
        ]
    };
}

module.exports = {
    calculateIrrigationPlan,
    calculateYieldScenario,
    validateIrrigationInput,
    validateYieldInput
};
