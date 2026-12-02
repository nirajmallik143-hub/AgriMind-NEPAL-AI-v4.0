'use strict';

const { isRecord, isUuid } = require('./validation-utils');

const METRICS = Object.freeze({
    soil_moisture_pct: { unit: '%', minimum: 0, maximum: 100 },
    soil_ph: { unit: 'pH', minimum: 0, maximum: 14 },
    nitrogen_mg_kg: { unit: 'mg/kg', minimum: 0, maximum: 20_000 },
    phosphorus_mg_kg: { unit: 'mg/kg', minimum: 0, maximum: 20_000 },
    potassium_mg_kg: { unit: 'mg/kg', minimum: 0, maximum: 20_000 },
    air_temperature_c: { unit: 'C', minimum: -40, maximum: 80 },
    air_humidity_pct: { unit: '%', minimum: 0, maximum: 100 },
    rainfall_mm: { unit: 'mm', minimum: 0, maximum: 500 },
    tank_level_pct: { unit: '%', minimum: 0, maximum: 100 }
});

const ISO_TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|([+-])(\d{2}):(\d{2}))$/;
const MAX_TELEMETRY_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

function invalid(message) {
    return { ok: false, message };
}

function parseTimestamp(value) {
    if (typeof value !== 'string') return null;
    const match = value.match(ISO_TIMESTAMP);
    if (!match) return null;
    const [, yearText, monthText, dayText, hourText, minuteText, secondText, , , offsetHourText, offsetMinuteText] = match;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const hour = Number(hourText);
    const minute = Number(minuteText);
    const second = Number(secondText);
    const calendarDate = new Date(Date.UTC(year, month - 1, day));
    if (calendarDate.getUTCFullYear() !== year || calendarDate.getUTCMonth() !== month - 1 ||
        calendarDate.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return null;
    if (offsetHourText !== undefined &&
        (Number(offsetHourText) > 14 || Number(offsetMinuteText) > 59 ||
            (Number(offsetHourText) === 14 && Number(offsetMinuteText) !== 0))) return null;
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? timestamp : null;
}

function validateTelemetryPayload(body, now = Date.now()) {
    if (!isRecord(body)) return invalid('Expected a JSON object.');
    if (Object.keys(body).some(key => !['sampleId', 'observedAt', 'readings'].includes(key))) {
        return invalid('Telemetry contains an unsupported field.');
    }
    if (!isUuid(body.sampleId)) return invalid('sampleId must be a UUID.');
    const observedAtMs = parseTimestamp(body.observedAt);
    if (observedAtMs === null || observedAtMs < now - MAX_TELEMETRY_AGE_MS ||
        observedAtMs > now + MAX_FUTURE_SKEW_MS) {
        return invalid('observedAt must be a valid timestamp no more than 30 days old or 5 minutes in the future.');
    }
    if (!Array.isArray(body.readings) || body.readings.length < 1 ||
        body.readings.length > Object.keys(METRICS).length) {
        return invalid('Provide between 1 and 9 sensor readings.');
    }

    const seen = new Set();
    const readings = [];
    for (const reading of body.readings) {
        if (!isRecord(reading) || Object.keys(reading).some(key => !['metric', 'value'].includes(key))) {
            return invalid('Each reading must contain only metric and value.');
        }
        const definition = METRICS[reading.metric];
        if (!definition || seen.has(reading.metric) || !Number.isFinite(reading.value) ||
            reading.value < definition.minimum || reading.value > definition.maximum) {
            return invalid('A sensor metric is unsupported, duplicated, or outside its allowed range.');
        }
        seen.add(reading.metric);
        readings.push({ metric: reading.metric, value: reading.value, unit: definition.unit });
    }

    return {
        ok: true,
        value: {
            sampleId: body.sampleId.toLowerCase(),
            observedAt: new Date(observedAtMs).toISOString(),
            readings
        }
    };
}

function validateTelemetryQuery(query, now = Date.now()) {
    if (!isRecord(query) || Object.keys(query).some(key =>
        !['farmId', 'deviceId', 'metric', 'from', 'to', 'limit'].includes(key))) {
        return invalid('Telemetry query contains an unsupported field.');
    }
    if (!isUuid(query.farmId)) return invalid('farmId must be a UUID.');
    if (query.deviceId !== undefined && !isUuid(query.deviceId)) return invalid('deviceId must be a UUID.');
    if (query.metric !== undefined && !Object.hasOwn(METRICS, query.metric)) {
        return invalid('Select a supported telemetry metric.');
    }

    const toMs = query.to === undefined ? now : parseTimestamp(query.to);
    const fromMs = query.from === undefined ? toMs - 7 * 24 * 60 * 60 * 1000 : parseTimestamp(query.from);
    if (fromMs === null || toMs === null || fromMs > toMs ||
        toMs > now + MAX_FUTURE_SKEW_MS ||
        toMs - fromMs > 90 * 24 * 60 * 60 * 1000) {
        return invalid('Choose a valid telemetry range of no more than 90 days.');
    }

    let limit = 100;
    if (query.limit !== undefined) {
        if (typeof query.limit !== 'string' || !/^\d{1,3}$/.test(query.limit)) {
            return invalid('limit must be an integer from 1 to 500.');
        }
        limit = Number(query.limit);
        if (limit < 1 || limit > 500) return invalid('limit must be an integer from 1 to 500.');
    }

    return {
        ok: true,
        value: {
            farmId: query.farmId.toLowerCase(),
            deviceId: query.deviceId?.toLowerCase(),
            metric: query.metric,
            from: new Date(fromMs).toISOString(),
            to: new Date(toMs).toISOString(),
            limit
        }
    };
}

function validateFarmId(value) {
    return isUuid(value) ? { ok: true, value: value.toLowerCase() } : invalid('farmId must be a UUID.');
}

function validateDeviceId(value) {
    return isUuid(value) ? { ok: true, value: value.toLowerCase() } : invalid('device id must be a UUID.');
}

module.exports = {
    MAX_FUTURE_SKEW_MS,
    MAX_TELEMETRY_AGE_MS,
    METRICS,
    parseTimestamp,
    validateDeviceId,
    validateFarmId,
    validateTelemetryPayload,
    validateTelemetryQuery
};
