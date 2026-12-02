'use strict';

const { isRecord, isUuid } = require('./validation-utils');

const REGIONS = new Set(['terai', 'midhills', 'himalaya']);
const USER_ROLES = new Set(['farmer', 'agronomist', 'admin']);

function invalid(message) {
    return { ok: false, message };
}

function validateFarmPayload(body) {
    if (!isRecord(body)) return invalid('Expected a JSON object.');
    if (Object.keys(body).some(key => !['name', 'region', 'district', 'latitude', 'longitude'].includes(key))) {
        return invalid('Farm request contains an unsupported field.');
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const district = body.district === undefined || body.district === null
        ? null
        : typeof body.district === 'string' ? body.district.trim() : null;
    if (name.length < 1 || name.length > 100 || /[\u0000-\u001f\u007f]/u.test(name)) {
        return invalid('Farm name must be 1–100 characters.');
    }
    if (!REGIONS.has(body.region)) return invalid('Select a supported Nepal agro-ecological region.');
    if (body.district !== undefined && body.district !== null &&
        (district === null || district.length < 1 || district.length > 80 || /[\u0000-\u001f\u007f]/u.test(district))) {
        return invalid('District must be 1–80 characters.');
    }

    const hasLatitude = body.latitude !== undefined && body.latitude !== null;
    const hasLongitude = body.longitude !== undefined && body.longitude !== null;
    if (hasLatitude !== hasLongitude) return invalid('Provide both coordinates or neither.');
    const latitude = hasLatitude ? body.latitude : null;
    const longitude = hasLongitude ? body.longitude : null;
    if (hasLatitude && (!Number.isFinite(latitude) || latitude < 26 || latitude > 31 ||
        !Number.isFinite(longitude) || longitude < 80 || longitude > 89)) {
        return invalid('Coordinates must be within the supported Nepal bounds.');
    }

    return { ok: true, value: { name, region: body.region, district, latitude, longitude } };
}

function validateFarmMemberPayload(body) {
    if (!isRecord(body)) return invalid('Expected a JSON object.');
    if (Object.keys(body).some(key => !['farmId', 'userId', 'role'].includes(key))) {
        return invalid('Membership request contains an unsupported field.');
    }
    if (!isUuid(body.farmId) || !isUuid(body.userId)) return invalid('Farm and user IDs must be valid UUIDs.');
    if (!['agronomist', 'viewer'].includes(body.role)) {
        return invalid('Membership role must be agronomist or viewer.');
    }
    return { ok: true, value: { farmId: body.farmId, userId: body.userId, role: body.role } };
}

function validateRolePayload(body) {
    if (!isRecord(body)) return invalid('Expected a JSON object.');
    if (Object.keys(body).some(key => !['userId', 'role'].includes(key))) {
        return invalid('Role request contains an unsupported field.');
    }
    if (!isUuid(body.userId) || !USER_ROLES.has(body.role)) {
        return invalid('Provide a valid user ID and role.');
    }
    return { ok: true, value: { userId: body.userId, role: body.role } };
}

function validateDevicePayload(body) {
    if (!isRecord(body)) return invalid('Expected a JSON object.');
    if (Object.keys(body).some(key => !['farmId', 'name', 'nodeIdentifier'].includes(key))) {
        return invalid('Device request contains an unsupported field.');
    }
    if (!isUuid(body.farmId)) return invalid('farmId must be a UUID.');
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 1 || name.length > 100 || /[\u0000-\u001f\u007f]/u.test(name)) {
        return invalid('Device name must be 1–100 characters.');
    }
    let nodeIdentifier = null;
    if (body.nodeIdentifier !== undefined && body.nodeIdentifier !== null && body.nodeIdentifier !== '') {
        if (typeof body.nodeIdentifier !== 'string' || body.nodeIdentifier.length > 100 ||
            !/^[A-Za-z0-9._:-]+$/.test(body.nodeIdentifier)) {
            return invalid('Node identifier may contain only letters, numbers, dot, underscore, colon, and hyphen.');
        }
        nodeIdentifier = body.nodeIdentifier;
    }
    return { ok: true, value: { farmId: body.farmId.toLowerCase(), name, nodeIdentifier } };
}

module.exports = {
    validateDevicePayload,
    validateFarmMemberPayload,
    validateFarmPayload,
    validateRolePayload
};
