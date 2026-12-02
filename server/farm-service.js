'use strict';

const { randomUUID } = require('node:crypto');
const { HttpError } = require('./errors');

function createFarmService(database) {
    async function list(user) {
        if (user.role === 'admin') {
            const result = await database.query(
                `SELECT id, name, region, district, latitude, longitude, created_at AS "createdAt"
                 FROM farms ORDER BY created_at DESC LIMIT 200`
            );
            return result.rows;
        }
        const result = await database.query(
            `SELECT f.id, f.name, f.region, f.district, f.latitude, f.longitude,
                    f.created_at AS "createdAt", m.farm_role AS "farmRole"
             FROM farms f
             JOIN farm_memberships m ON m.farm_id = f.id
             WHERE m.user_id = $1
             ORDER BY f.created_at DESC LIMIT 200`,
            [user.id]
        );
        return result.rows;
    }

    async function create(user, farm) {
        if (!['farmer', 'admin'].includes(user.role)) {
            throw new HttpError(403, 'ROLE_NOT_ALLOWED', 'Only farmers or administrators can register a farm.');
        }
        const id = randomUUID();
        return database.withTransaction(async client => {
            const result = await client.query(
                `INSERT INTO farms (id, name, region, district, latitude, longitude)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING id, name, region, district, latitude, longitude, created_at AS "createdAt"`,
                [id, farm.name, farm.region, farm.district, farm.latitude, farm.longitude]
            );
            await client.query(
                `INSERT INTO farm_memberships (farm_id, user_id, farm_role)
                 VALUES ($1, $2, 'owner')`,
                [id, user.id]
            );
            await client.query(
                `INSERT INTO audit_logs (id, actor_user_id, farm_id, action, resource_type, resource_id)
                 VALUES ($1, $2, $3, 'farm.created', 'farm', $3)`,
                [randomUUID(), user.id, id]
            );
            return result.rows[0];
        });
    }

    async function addMember(actor, { farmId, userId, role }) {
        return database.withTransaction(async client => {
            if (actor.role === 'admin') {
                const farm = await client.query('SELECT id FROM farms WHERE id = $1', [farmId]);
                if (!farm.rows[0]) {
                    throw new HttpError(404, 'FARM_NOT_FOUND', 'Farm was not found or you do not have access.');
                }
            } else {
                const membership = await client.query(
                    `SELECT farm_role FROM farm_memberships
                     WHERE farm_id = $1 AND user_id = $2 FOR UPDATE`,
                    [farmId, actor.id]
                );
                if (!membership.rows[0]) {
                    throw new HttpError(404, 'FARM_NOT_FOUND', 'Farm was not found or you do not have access.');
                }
                if (membership.rows[0].farm_role !== 'owner') {
                    throw new HttpError(403, 'ROLE_NOT_ALLOWED', 'Only a farm owner or administrator can manage memberships.');
                }
            }

            const target = await client.query(
                `SELECT role FROM users WHERE id = $1 AND disabled_at IS NULL`,
                [userId]
            );
            if (!target.rows[0]) {
                throw new HttpError(404, 'USER_NOT_FOUND', 'Active user was not found.');
            }
            if ((role === 'agronomist' && target.rows[0].role !== 'agronomist') ||
                (role === 'viewer' && target.rows[0].role === 'admin')) {
                throw new HttpError(400, 'MEMBERSHIP_ROLE_MISMATCH', 'The requested farm role does not match the account role.');
            }

            const existing = await client.query(
                `SELECT farm_role FROM farm_memberships
                 WHERE farm_id = $1 AND user_id = $2 FOR UPDATE`,
                [farmId, userId]
            );
            if (existing.rows[0]?.farm_role === 'owner') {
                throw new HttpError(409, 'FARM_OWNER_IMMUTABLE', 'Farm ownership cannot be changed through membership management.');
            }
            const membershipAction = existing.rows[0] ? 'farm.member_role_changed' : 'farm.member_added';
            const inserted = await client.query(
                `INSERT INTO farm_memberships (farm_id, user_id, farm_role)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (farm_id, user_id) DO UPDATE SET farm_role = EXCLUDED.farm_role
                 RETURNING farm_id AS "farmId", user_id AS "userId", farm_role AS role`,
                [farmId, userId, role]
            );
            await client.query(
                `INSERT INTO audit_logs (id, actor_user_id, farm_id, action, resource_type, resource_id, details)
                 VALUES ($1, $2, $3, $4, 'user', $5, $6::jsonb)`,
                [randomUUID(), actor.id, farmId, membershipAction, userId, JSON.stringify({ role })]
            );
            return inserted.rows[0];
        });
    }

    async function updateUserRole(actor, { userId, role }) {
        if (actor.role !== 'admin') {
            throw new HttpError(403, 'ROLE_NOT_ALLOWED', 'Only administrators can change account roles.');
        }
        return database.withTransaction(async client => {
            await client.query('SELECT pg_advisory_xact_lock($1)', [517_110_043]);
            const current = await client.query(
                `SELECT role FROM users WHERE id = $1 AND disabled_at IS NULL FOR UPDATE`,
                [userId]
            );
            if (!current.rows[0]) throw new HttpError(404, 'USER_NOT_FOUND', 'Active user was not found.');
            if (current.rows[0].role === 'admin' && role !== 'admin') {
                const admins = await client.query(
                    `SELECT count(*)::integer AS count FROM users
                     WHERE role = 'admin' AND disabled_at IS NULL`
                );
                if (admins.rows[0].count <= 1) {
                    throw new HttpError(409, 'LAST_ADMIN_REQUIRED', 'The final active administrator cannot be demoted.');
                }
            }
            const updated = await client.query(
                `UPDATE users SET role = $2, updated_at = now()
                 WHERE id = $1 AND disabled_at IS NULL
                 RETURNING id, email, full_name AS name, role`,
                [userId, role]
            );
            if (role !== 'agronomist') {
                await client.query(
                    `UPDATE farm_memberships SET farm_role = 'viewer'
                     WHERE user_id = $1 AND farm_role = 'agronomist'`,
                    [userId]
                );
            }
            await client.query(
                `INSERT INTO audit_logs (id, actor_user_id, action, resource_type, resource_id, details)
                 VALUES ($1, $2, 'account.role_changed', 'user', $3, $4::jsonb)`,
                [randomUUID(), actor.id, userId, JSON.stringify({ oldRole: current.rows[0].role, newRole: role })]
            );
            return updated.rows[0];
        });
    }

    return { addMember, create, list, updateUserRole };
}

module.exports = { createFarmService };
