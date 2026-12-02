'use strict';

const KALIMATI_URL = 'https://kalimatimarket.gov.np/api/daily-prices/en';
const OPEN_METEO_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const OPEN_METEO_ELEVATION_URL = 'https://api.open-meteo.com/v1/elevation';

const WEATHER_LOCATIONS = Object.freeze({
    bharatpur: { label: 'Bharatpur, Chitwan', latitude: 27.6835, longitude: 84.43 },
    dhulikhel: { label: 'Dhulikhel, Kavre', latitude: 27.62, longitude: 85.52 },
    pokhara: { label: 'Pokhara, Kaski', latitude: 28.2096, longitude: 83.9856 },
    jomsom: { label: 'Jomsom, Mustang', latitude: 28.7808, longitude: 83.7247 }
});

const TERRAIN_SITES = Object.freeze({
    kavre: {
        label: 'Dhulikhel area, Kavre',
        latitude: 27.62,
        longitude: 85.52,
        halfSpan: 0.04
    },
    kaski: {
        label: 'Pokhara area, Kaski',
        latitude: 28.2096,
        longitude: 83.9856,
        halfSpan: 0.05
    }
});

const responseCache = new Map();
const CACHE_MS = 5 * 60 * 1000;
const MAX_PROVIDER_RESPONSE_BYTES = 1_000_000;

function responseTooLargeError() {
    const error = new Error('The data provider response exceeded the size limit.');
    error.code = 'PROVIDER_RESPONSE_TOO_LARGE';
    return error;
}

async function readBoundedResponseText(response, controller) {
    const readerFactory = response.body?.getReader;
    if (typeof readerFactory === 'function') {
        const reader = readerFactory.call(response.body);
        const chunks = [];
        let size = 0;
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                size += value.byteLength;
                if (size > MAX_PROVIDER_RESPONSE_BYTES) {
                    controller.abort();
                    throw responseTooLargeError();
                }
                chunks.push(Buffer.from(value));
            }
        } finally {
            reader.releaseLock();
        }
        return Buffer.concat(chunks, size).toString('utf8');
    }

    if (typeof response.text !== 'function') {
        const error = new Error('The data provider response could not be read.');
        error.code = 'PROVIDER_RESPONSE_INVALID';
        throw error;
    }
    const body = await response.text();
    if (Buffer.byteLength(body, 'utf8') > MAX_PROVIDER_RESPONSE_BYTES) {
        controller.abort();
        throw responseTooLargeError();
    }
    return body;
}

async function requestJson(url, { timeoutMs = 8000, fetchImpl = fetch } = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetchImpl(url, {
            headers: { Accept: 'application/json' },
            redirect: 'error',
            signal: controller.signal
        });
        if (!response.ok) {
            const error = new Error('The data provider returned a non-success status.');
            error.code = 'PROVIDER_HTTP_ERROR';
            throw error;
        }
        const contentLength = Number(response.headers?.get?.('content-length'));
        if (Number.isFinite(contentLength) && contentLength > MAX_PROVIDER_RESPONSE_BYTES) {
            throw responseTooLargeError();
        }
        const body = await readBoundedResponseText(response, controller);
        try {
            return JSON.parse(body);
        } catch {
            const error = new Error('The data provider returned invalid JSON.');
            error.code = 'PROVIDER_INVALID_JSON';
            throw error;
        }
    } finally {
        clearTimeout(timeout);
    }
}

function firstValue(object, keys) {
    for (const key of keys) {
        const value = object?.[key];
        if (value !== undefined && value !== null && value !== '') return value;
    }
    return undefined;
}

function parsePrice(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        return parsePrice(firstValue(value, ['english', 'en', 'value']));
    }
    if (typeof value !== 'string') return null;
    const normalized = value.replace(/,/g, '').replace(/^(?:NPR|Rs\.?|रू)\s*/i, '').trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
    const amount = Number(normalized);
    return Number.isFinite(amount) ? amount : null;
}

function textValue(value) {
    if (typeof value === 'string') return value.trim();
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        const english = firstValue(value, ['english', 'en', 'name', 'value']);
        return typeof english === 'string' ? english.trim() : '';
    }
    return '';
}

function normalizeMarketRow(row) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
    const commodity = textValue(firstValue(row, ['commodityName', 'commodityname', 'commodity_name', 'commodity', 'item', 'name']));
    const priceFields = row.prices && typeof row.prices === 'object' && !Array.isArray(row.prices)
        ? row.prices
        : row;
    const minimum = parsePrice(firstValue(priceFields, ['minimum', 'min', 'minPrice', 'min_price', 'minimum_price']));
    const maximum = parsePrice(firstValue(priceFields, ['maximum', 'max', 'maxPrice', 'max_price', 'maximum_price']));
    const average = parsePrice(firstValue(priceFields, ['average', 'avg', 'averagePrice', 'avgPrice', 'avg_price', 'average_price']));
    const unit = textValue(firstValue(priceFields, ['unit'])) || textValue(firstValue(row, ['unit']));

    if (!commodity || commodity.length > 120 || !unit || unit.length > 40 ||
        minimum === null || maximum === null || average === null ||
        minimum < 0 || minimum > average || average > maximum || maximum > 1_000_000) {
        return null;
    }
    return { commodity, unit, minimumNpr: minimum, maximumNpr: maximum, averageNpr: average };
}

function normalizeMarketResponse(payload, retrievedAt = new Date().toISOString()) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
        typeof payload.date !== 'string' || !payload.date.trim() ||
        !Array.isArray(payload.prices)) {
        const error = new Error('The official market feed returned an unsupported data shape.');
        error.code = 'PROVIDER_SCHEMA_INVALID';
        throw error;
    }
    const sourceRowCount = payload.prices.length;
    const prices = payload.prices.slice(0, 500).map(normalizeMarketRow).filter(Boolean);
    if (prices.length === 0) {
        const error = new Error('The official market feed did not contain usable price rows.');
        error.code = 'PROVIDER_SCHEMA_INVALID';
        throw error;
    }
    return {
        market: 'Kalimati Fruits and Vegetable Market',
        marketDate: payload.date.trim().slice(0, 80),
        source: KALIMATI_URL,
        retrievedAt,
        sourceRowCount,
        omittedRowCount: sourceRowCount - prices.length,
        prices
    };
}

function normalizeWeatherResponse(payload, locationKey, retrievedAt = new Date().toISOString()) {
    const location = WEATHER_LOCATIONS[locationKey];
    const current = payload?.current;
    const daily = payload?.daily;
    if (!location || !current || typeof current.time !== 'string' ||
        !Number.isFinite(current.temperature_2m) ||
        !Number.isFinite(current.relative_humidity_2m) ||
        !Number.isFinite(current.precipitation) ||
        !Number.isInteger(current.weather_code) ||
        !daily || !Array.isArray(daily.time) ||
        !Array.isArray(daily.precipitation_sum) ||
        !Array.isArray(daily.temperature_2m_max) ||
        !Array.isArray(daily.temperature_2m_min) ||
        daily.time.length < 1 ||
        ![daily.precipitation_sum, daily.temperature_2m_max, daily.temperature_2m_min]
            .every(values => values.length === daily.time.length && values.every(Number.isFinite))) {
        const error = new Error('The weather provider returned an unsupported data shape.');
        error.code = 'PROVIDER_SCHEMA_INVALID';
        throw error;
    }
    return {
        location: location.label,
        locationType: 'representative area forecast, not an on-farm observation',
        coordinates: { latitude: payload.latitude, longitude: payload.longitude },
        modelElevationMeters: Number.isFinite(payload.elevation) ? payload.elevation : null,
        source: 'https://open-meteo.com/',
        retrievedAt,
        current: {
            time: current.time,
            temperatureC: current.temperature_2m,
            humidityPct: current.relative_humidity_2m,
            precipitationMm: current.precipitation,
            weatherCode: current.weather_code
        },
        daily: daily.time.map((date, index) => ({
            date,
            precipitationSumMm: daily.precipitation_sum[index],
            temperatureMaxC: daily.temperature_2m_max[index],
            temperatureMinC: daily.temperature_2m_min[index]
        }))
    };
}

function buildElevationCoordinates(siteKey, size = 9) {
    const site = TERRAIN_SITES[siteKey];
    if (!site || !Number.isInteger(size) || size < 3 || size > 9) {
        const error = new Error('Select a supported terrain site.');
        error.code = 'INVALID_SITE';
        throw error;
    }
    const latitudes = [];
    const longitudes = [];
    for (let row = 0; row < size; row += 1) {
        const fraction = row / (size - 1);
        const latitude = site.latitude + (fraction * 2 - 1) * site.halfSpan;
        for (let column = 0; column < size; column += 1) {
            const longitudeFraction = column / (size - 1);
            const longitude = site.longitude + (longitudeFraction * 2 - 1) * site.halfSpan;
            latitudes.push(Number(latitude.toFixed(5)));
            longitudes.push(Number(longitude.toFixed(5)));
        }
    }
    return { site, size, latitudes, longitudes };
}

function normalizeElevationResponse(payload, siteKey, retrievedAt = new Date().toISOString()) {
    const coordinates = buildElevationCoordinates(siteKey);
    const elevation = payload?.elevation;
    if (!Array.isArray(elevation) ||
        elevation.length !== coordinates.size * coordinates.size ||
        !elevation.every(value => Number.isFinite(value) && value >= -500 && value <= 9000)) {
        const error = new Error('The elevation provider returned an unsupported data shape.');
        error.code = 'PROVIDER_SCHEMA_INVALID';
        throw error;
    }
    const minimumMeters = Math.min(...elevation);
    const maximumMeters = Math.max(...elevation);
    return {
        site: coordinates.site.label,
        siteType: 'regional terrain sample, not a surveyed farm boundary',
        size: coordinates.size,
        elevationsMeters: elevation,
        minimumMeters,
        maximumMeters,
        centerMeters: elevation[Math.floor(elevation.length / 2)],
        source: 'https://api.open-meteo.com/v1/elevation',
        sourceDescription: 'Open-Meteo elevation model; elevations are approximate at terrain-grid scale.',
        retrievedAt
    };
}

async function cached(key, loader, now = Date.now) {
    const existing = responseCache.get(key);
    if (existing && existing.expiresAt > now()) return { ...existing.value, cached: true };
    const value = await loader();
    responseCache.set(key, { value, expiresAt: now() + CACHE_MS });
    return { ...value, cached: false };
}

async function getMarketPrices(options = {}) {
    return cached('market:kalimati:en', async () => {
        const payload = await requestJson(KALIMATI_URL, options);
        return normalizeMarketResponse(payload);
    }, options.now);
}

async function getWeather(locationKey, options = {}) {
    const location = WEATHER_LOCATIONS[locationKey];
    if (!location) {
        const error = new Error('Select a supported Nepal weather location.');
        error.code = 'INVALID_LOCATION';
        throw error;
    }
    return cached(`weather:${locationKey}`, async () => {
        const url = new URL(OPEN_METEO_FORECAST_URL);
        url.search = new URLSearchParams({
            latitude: String(location.latitude),
            longitude: String(location.longitude),
            current: 'temperature_2m,relative_humidity_2m,precipitation,weather_code',
            daily: 'precipitation_sum,temperature_2m_max,temperature_2m_min',
            timezone: 'Asia/Kathmandu',
            forecast_days: '3'
        }).toString();
        const payload = await requestJson(url, options);
        return normalizeWeatherResponse(payload, locationKey);
    }, options.now);
}

async function getTerrain(siteKey, options = {}) {
    const coordinates = buildElevationCoordinates(siteKey);
    return cached(`terrain:${siteKey}`, async () => {
        const url = new URL(OPEN_METEO_ELEVATION_URL);
        url.search = new URLSearchParams({
            latitude: coordinates.latitudes.join(','),
            longitude: coordinates.longitudes.join(',')
        }).toString();
        const payload = await requestJson(url, options);
        return normalizeElevationResponse(payload, siteKey);
    }, options.now);
}

module.exports = {
    KALIMATI_URL,
    TERRAIN_SITES,
    WEATHER_LOCATIONS,
    buildElevationCoordinates,
    getMarketPrices,
    getTerrain,
    getWeather,
    normalizeElevationResponse,
    normalizeMarketResponse,
    normalizeMarketRow,
    normalizeWeatherResponse,
    requestJson
};
