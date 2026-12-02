'use strict';

const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { HttpError } = require('./errors');
const { METRICS } = require('./telemetry-validation');

const STALE_AFTER_MS = 24 * 60 * 60 * 1000;
const DEVICE_TOKEN_PATTERN = /^agri_[A-Za-z0-9_-]{43}$/;

function hashDeviceToken(token) {
    return createHash('sha256').update(token, 'utf8').digest('hex');
}

function createDeviceToken() {
    return `agri_${randomBytes(32).toString('base64url')}`;
}

function deviceStatus(device, now = Date.now()) {
    if (device.revokedAt) return 'revoked';
    if (!device.lastSeenAt) return 'awaiting_first_reading';
    return now - new Date(device.lastSeenAt).getTime() > STALE_AFTER_MS
        ? 'stale'
        : 'reporting_recently';
}

function createSensorService(database) {
    async function requireFarmRole(client, user, farmId, allowedRoles) {
        if (user.role === 'admin') return;
        const membership = await client.query(
            `SELECT farm_role FROM farm_memberships WHERE farm_id = $1 AND user_id = $2`,
            [farmId, user.id]
        );
        if (!membership.rows[0]) {
            throw new HttpError(404, 'FARM_NOT_FOUND', 'Farm was not found or you do not have access.');
        }
        if (!allowedRoles.includes(membership.rows[0].farm_role)) {
            throw new HttpError(403, 'ROLE_NOT_ALLOWED', 'Your farm role does not allow this operation.');
        }
    }

    async function registerDevice(user, { farmId, name, nodeIdentifier }) {
        const id = randomUUID();
        const token = createDeviceToken();
        const createdAt = new Date();
        await database.withTransaction(async client => {
            await requireFarmRole(client, user, farmId, ['owner', 'agronomist']);
            await client.query(
                `INSERT INTO sensor_devices (id, farm_id, name, node_identifier, token_hash, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6)`,
                [id, farmId, name, nodeIdentifier, hashDeviceToken(token), user.id]
            );
            await client.query(
                `INSERT INTO audit_logs (id, actor_user_id, farm_id, action, resource_type, resource_id, details)
                 VALUES ($1, $2, $3, 'device.registered', 'sensor_device', $4, $5::jsonb)`,
                [randomUUID(), user.id, farmId, id, JSON.stringify({ name, nodeIdentifier })]
            );
        });
        return { id, farmId, name, nodeIdentifier, createdAt: createdAt.toISOString(), deviceToken: token };
    }

    async function listDevices(user, farmId) {
        await requireFarmRole(database, user, farmId, ['owner', 'agronomist', 'viewer']);
        const result = await database.query(
            `SELECT id, farm_id AS "farmId", name, node_identifier AS "nodeIdentifier",
                    created_at AS "createdAt", last_seen_at AS "lastSeenAt",
                    revoked_at AS "revokedAt"
             FROM sensor_devices WHERE farm_id = $1
             ORDER BY created_at DESC LIMIT 200`,
            [farmId]
        );
        return result.rows.map(device => ({ ...device, status: deviceStatus(device) }));
    }

    async function revokeDevice(user, deviceId) {
        return database.withTransaction(async client => {
            const result = await client.query(
                `SELECT id, farm_id AS "farmId", name, revoked_at AS "revokedAt"
                 FROM sensor_devices WHERE id = $1 FOR UPDATE`,
                [deviceId]
            );
            const device = result.rows[0];
            if (!device) throw new HttpError(404, 'DEVICE_NOT_FOUND', 'Sensor device was not found.');
            await requireFarmRole(client, user, device.farmId, ['owner', 'agronomist']);
            if (!device.revokedAt) {
                await client.query(
                    `UPDATE sensor_devices SET revoked_at = now() WHERE id = $1`,
                    [deviceId]
                );
                await client.query(
                    `INSERT INTO audit_logs (id, actor_user_id, farm_id, action, resource_type, resource_id)
                     VALUES ($1, $2, $3, 'device.revoked', 'sensor_device', $4)`,
                    [randomUUID(), user.id, device.farmId, deviceId]
                );
            }
            return { id: device.id, farmId: device.farmId, status: 'revoked' };
        });
    }

    async function ingest(token, sample) {
        if (typeof token !== 'string' || !DEVICE_TOKEN_PATTERN.test(token)) return null;
        const tokenHash = hashDeviceToken(token);
        return database.withTransaction(async client => {
            const deviceResult = await client.query(
                `SELECT id, farm_id FROM sensor_devices
                 WHERE token_hash = $1 AND revoked_at IS NULL FOR UPDATE`,
                [tokenHash]
            );
            const device = deviceResult.rows[0];
            if (!device) return null;

            const sampleResult = await client.query(
                `INSERT INTO telemetry_samples (id, device_id, sample_id, observed_at)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (device_id, sample_id) DO NOTHING
                 RETURNING id`,
                [randomUUID(), device.id, sample.sampleId, sample.observedAt]
            );
            if (!sampleResult.rows[0]) return { accepted: false, duplicate: true };

            for (const reading of sample.readings) {
                const definition = METRICS[reading.metric];
                await client.query(
                    `INSERT INTO sensor_readings (id, sample_id, metric, value, unit)
                     VALUES ($1, $2, $3, $4, $5)`,
                    [randomUUID(), sampleResult.rows[0].id, reading.metric, reading.value, definition.unit]
                );
            }
            await client.query(
                `UPDATE sensor_devices
                 SET last_seen_at = GREATEST(COALESCE(last_seen_at, $2), $2)
                 WHERE id = $1 AND revoked_at IS NULL`,
                [device.id, sample.observedAt]
            );
            return { accepted: true, duplicate: false };
        });
    }

    async function readings(user, query) {
        await requireFarmRole(database, user, query.farmId, ['owner', 'agronomist', 'viewer']);
        const values = [query.farmId, query.from, query.to];
        const filters = ['d.farm_id = $1', 's.observed_at >= $2', 's.observed_at <= $3'];
        if (query.deviceId) {
            values.push(query.deviceId);
            filters.push(`d.id = $${values.length}`);
        }
        if (query.metric) {
            values.push(query.metric);
            filters.push(`r.metric = $${values.length}`);
        }
        values.push(query.limit);
        const result = await database.query(
            `SELECT d.id AS "deviceId", d.name AS "deviceName", s.sample_id AS "sampleId",
                    s.observed_at AS "observedAt", s.received_at AS "receivedAt",
                    r.metric, r.value, r.unit
             FROM sensor_readings r
             JOIN telemetry_samples s ON s.id = r.sample_id
             JOIN sensor_devices d ON d.id = s.device_id
             WHERE ${filters.join(' AND ')}
             ORDER BY s.observed_at DESC, r.metric ASC
             LIMIT $${values.length}`,
            values
        );
        return result.rows;
    }

    async function alerts(user, farmId) {
        const devices = await listDevices(user, farmId);
        const alerts = devices
            .filter(device => ['stale', 'awaiting_first_reading'].includes(device.status))
            .map(device => ({
                type: device.status === 'stale' ? 'sensor_stale' : 'sensor_never_reported',
                deviceId: device.id,
                deviceName: device.name,
                lastSeenAt: device.lastSeenAt,
                status: device.status
            }));
        return {
            generatedAt: new Date().toISOString(),
            staleAfterSeconds: STALE_AFTER_MS / 1000,
            alerts
        };
    }

    return { alerts, ingest, listDevices, readings, registerDevice, revokeDevice };
}

async function requireFarmRole(database, user, farmId, allowedRoles) {
    if (user.role === 'admin') return;
    const membership = await database.query(
        `SELECT farm_role FROM farm_memberships WHERE farm_id = $1 AND user_id = $2`,
        [farmId, user.id]
    );
    if (!membership.rows[0]) {
        throw new HttpError(404, 'FARM_NOT_FOUND', 'Farm was not found or you do not have access.');
    }
    if (!allowedRoles.includes(membership.rows[0].farm_role)) {
        throw new HttpError(403, 'ROLE_NOT_ALLOWED', 'Your farm role does not allow this operation.');
    }
}

module.exports = {
    DEVICE_TOKEN_PATTERN,
    STALE_AFTER_MS,
    createDeviceToken,
    createSensorService,
    deviceStatus,
    hashDeviceToken
};
