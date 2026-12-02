'use strict';

(function exposeTelemetryView(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.AgriMindTelemetry = api;
})(typeof globalThis === 'object' ? globalThis : null, function createTelemetryView() {
    const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const MAX_READINGS = 500;

    function mapSoilMoistureReadings(readings) {
        if (!Array.isArray(readings) || readings.length > MAX_READINGS) {
            throw new TypeError('Telemetry response must contain at most 500 readings.');
        }

        const samples = new Set();
        const points = readings.map(reading => {
            if (!reading || typeof reading !== 'object' ||
                reading.metric !== 'soil_moisture_pct' || reading.unit !== '%' ||
                typeof reading.deviceId !== 'string' || !UUID_PATTERN.test(reading.deviceId) ||
                typeof reading.sampleId !== 'string' || !UUID_PATTERN.test(reading.sampleId) ||
                typeof reading.deviceName !== 'string' || !reading.deviceName.trim() ||
                typeof reading.observedAt !== 'string' ||
                !/(?:Z|[+-]\d{2}:\d{2})$/i.test(reading.observedAt) ||
                typeof reading.value !== 'number' || !Number.isFinite(reading.value) ||
                reading.value < 0 || reading.value > 100) {
                throw new TypeError('Telemetry response contains an invalid soil-moisture reading.');
            }

            const timestamp = Date.parse(reading.observedAt);
            if (!Number.isFinite(timestamp)) {
                throw new TypeError('Telemetry response contains an invalid observation time.');
            }

            const sampleKey = `${reading.deviceId}:${reading.sampleId}`;
            if (samples.has(sampleKey)) {
                throw new TypeError('Telemetry response contains duplicate device samples.');
            }
            samples.add(sampleKey);
            return {
                deviceId: reading.deviceId,
                deviceName: reading.deviceName,
                sampleId: reading.sampleId,
                observedAt: new Date(timestamp).toISOString(),
                value: reading.value
            };
        });

        return points.sort((left, right) => Date.parse(left.observedAt) - Date.parse(right.observedAt));
    }

    return { mapSoilMoistureReadings };
});
