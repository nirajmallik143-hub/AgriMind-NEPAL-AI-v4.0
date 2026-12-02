'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
    validateLoginPayload,
    validateRegistrationPayload
} = require('../server/user-validation');
const {
    validateDevicePayload,
    validateFarmMemberPayload,
    validateFarmPayload,
    validateRolePayload
} = require('../server/farm-validation');

const FARM_ID = 'd783f2ac-b954-4f4a-9a69-f776ca14d300';
const USER_ID = '92d48cdd-95c3-4629-9b96-72ef59237a86';

test('registration normalizes email and never accepts a caller-selected role', () => {
    const result = validateRegistrationPayload({
        name: '  किसान  ',
        email: ' Farmer@Example.NP ',
        password: 'a long passphrase 2048'
    });
    assert.equal(result.ok, true);
    assert.equal(result.value.name, 'किसान');
    assert.equal(result.value.email, 'farmer@example.np');
    assert.equal(validateRegistrationPayload({
        name: 'Farmer',
        email: 'farmer@example.np',
        password: 'a long passphrase 2048',
        role: 'admin'
    }).ok, false);
    assert.equal(validateRegistrationPayload({
        name: 'F',
        email: 'farmer@example.np',
        password: 'short'
    }).ok, false);
});

test('login accepts only bounded email and password fields', () => {
    assert.equal(validateLoginPayload({
        email: 'FARMER@example.np',
        password: 'password'
    }).value.email, 'farmer@example.np');
    assert.equal(validateLoginPayload({
        email: 'farmer@example.np',
        password: 'password',
        role: 'admin'
    }).ok, false);
});

test('farm and membership inputs validate regional coordinates and prevent owner-role injection', () => {
    assert.equal(validateFarmPayload({
        name: 'Demo farm',
        region: 'midhills',
        district: 'Kavrepalanchok',
        latitude: 27.62,
        longitude: 85.52
    }).ok, true);
    assert.equal(validateFarmPayload({
        name: 'Bad coordinates',
        region: 'midhills',
        latitude: 27.62
    }).ok, false);
    assert.equal(validateFarmMemberPayload({
        farmId: FARM_ID,
        userId: USER_ID,
        role: 'owner'
    }).ok, false);
    assert.equal(validateRolePayload({ userId: USER_ID, role: 'admin' }).ok, true);
    assert.equal(validateDevicePayload({
        farmId: FARM_ID,
        name: 'Soil node 1',
        nodeIdentifier: 'AA:BB:01'
    }).ok, true);
});
