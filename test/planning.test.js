'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
    calculateIrrigationPlan,
    calculateYieldScenario,
    validateIrrigationInput,
    validateYieldInput
} = require('../server/planning');

const validIrrigationInput = {
    crop: 'maize',
    growthStage: 'vegetative',
    soilMoisturePct: 20,
    targetMoisturePct: 40,
    rootZoneAvailableWaterMm: 100,
    effectiveRainNext24hMm: 5,
    fieldAreaM2: 100,
    deliveryEfficiencyPct: 80,
    availableWaterLiters: 2000
};

test('irrigation estimate uses explicit soil, rain, area, efficiency, and water inputs', () => {
    const validation = validateIrrigationInput(validIrrigationInput);
    assert.equal(validation.ok, true);
    const result = calculateIrrigationPlan(validation.value);

    assert.equal(result.status, 'planning_only');
    assert.deepEqual(result.estimates, {
        soilDeficitMm: 20,
        effectiveRainNext24hMm: 5,
        netIrrigationMm: 15,
        estimatedGrossWaterLiters: 1875,
        waterAvailabilitySufficient: true
    });
    assert.equal(result.safety.physicalActuationEnabled, false);
    assert.equal(result.safety.hardwareCommandSent, false);
});

test('irrigation plan declines action when rainfall covers the deficit or water is insufficient', () => {
    const rainCovered = calculateIrrigationPlan({
        ...validIrrigationInput,
        effectiveRainNext24hMm: 30
    });
    const waterShort = calculateIrrigationPlan({
        ...validIrrigationInput,
        availableWaterLiters: 100
    });

    assert.equal(rainCovered.status, 'no_irrigation_indicated');
    assert.equal(waterShort.status, 'insufficient_water');
    assert.equal(validateIrrigationInput({ ...validIrrigationInput, targetMoisturePct: 101 }).ok, false);
});

test('yield scenario scales supplied lower/expected/upper estimates without invented uplift', () => {
    const input = {
        crop: 'potato',
        season: '2026 spring',
        source: 'Farmer-recorded 2025 plot result',
        fieldAreaM2: 1000,
        lowYieldKgPerHa: 10000,
        expectedYieldKgPerHa: 15000,
        highYieldKgPerHa: 20000
    };
    const validation = validateYieldInput(input);
    assert.equal(validation.ok, true);
    const result = calculateYieldScenario(validation.value);

    assert.deepEqual(result.estimatesKg, { low: 1000, expected: 1500, high: 2000 });
    assert.equal(result.type, 'user-supplied scenario projection');
    assert.equal(validateYieldInput({ ...input, lowYieldKgPerHa: 16000 }).ok, false);
});
