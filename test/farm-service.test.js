'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { HttpError } = require('../server/errors');
const { createFarmService } = require('../server/farm-service');

const FARM_ID = 'd783f2ac-b954-4f4a-9a69-f776ca14d300';
const OWNER_ID = '92d48cdd-95c3-4629-9b96-72ef59237a86';
const MEMBER_ID = '1c2a17e4-42b4-4e49-8e6e-cceaf7b9c9b3';

test('farm creation atomically assigns the creator owner access and records the correct farm', async () => {
    const calls = [];
    const database = {
        withTransaction: callback => callback({
            query: async (sql, values) => {
                calls.push({ sql, values });
                if (sql.includes('INSERT INTO farms')) {
                    return { rows: [{ id: values[0], name: values[1] }], rowCount: 1 };
                }
                return { rows: [], rowCount: 1 };
            }
        })
    };
    const service = createFarmService(database);
    const result = await service.create(
        { id: OWNER_ID, role: 'farmer' },
        { name: 'North terrace', region: 'midhills', district: 'Kavre', latitude: 27.62, longitude: 85.52 }
    );

    assert.equal(result.name, 'North terrace');
    const membership = calls.find(call => call.sql.includes('INSERT INTO farm_memberships'));
    assert.equal(membership.values[0], result.id);
    assert.equal(membership.values[1], OWNER_ID);
    const audit = calls.find(call => call.sql.includes('INSERT INTO audit_logs'));
    assert.equal(audit.values[2], result.id);
});

test('farm owners can add an assigned agronomist but viewers cannot manage membership', async () => {
    let membershipReads = 0;
    const database = {
        withTransaction: callback => callback({
            query: async sql => {
                if (sql.includes('SELECT farm_role')) {
                    membershipReads += 1;
                    return membershipReads === 1
                        ? { rows: [{ farm_role: 'owner' }], rowCount: 1 }
                        : { rows: [], rowCount: 0 };
                }
                if (sql.includes('SELECT role FROM users')) return { rows: [{ role: 'agronomist' }], rowCount: 1 };
                if (sql.includes('INSERT INTO farm_memberships')) {
                    return { rows: [{ farmId: FARM_ID, userId: MEMBER_ID, role: 'agronomist' }], rowCount: 1 };
                }
                return { rows: [], rowCount: 1 };
            }
        })
    };
    const service = createFarmService(database);
    const result = await service.addMember(
        { id: OWNER_ID, role: 'farmer' },
        { farmId: FARM_ID, userId: MEMBER_ID, role: 'agronomist' }
    );
    assert.equal(result.role, 'agronomist');

    const viewerDb = {
        withTransaction: callback => callback({
            query: async () => ({ rows: [{ farm_role: 'viewer' }], rowCount: 1 })
        })
    };
    await assert.rejects(
        createFarmService(viewerDb).addMember(
            { id: MEMBER_ID, role: 'farmer' },
            { farmId: FARM_ID, userId: OWNER_ID, role: 'viewer' }
        ),
        error => error instanceof HttpError && error.status === 403
    );
});

test('the last active administrator cannot be demoted through role management', async () => {
    const calls = [];
    const database = {
        withTransaction: callback => callback({
            query: async sql => {
                calls.push(sql);
                if (sql.includes('SELECT role FROM users')) return { rows: [{ role: 'admin' }], rowCount: 1 };
                if (sql.includes('SELECT count(*)')) return { rows: [{ count: 1 }], rowCount: 1 };
                return { rows: [], rowCount: 1 };
            }
        })
    };
    await assert.rejects(
        createFarmService(database).updateUserRole(
            { id: OWNER_ID, role: 'admin' },
            { userId: MEMBER_ID, role: 'farmer' }
        ),
        error => error instanceof HttpError && error.code === 'LAST_ADMIN_REQUIRED'
    );
    assert.equal(calls.some(sql => sql.startsWith('UPDATE users')), false);
});
