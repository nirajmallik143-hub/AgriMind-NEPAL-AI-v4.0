'use strict';

const { Pool } = require('pg');

const poolKey = Symbol.for('agrimind-nepal-ai.pg-pool');

class DatabaseConfigurationError extends Error {
    constructor(code, message) {
        super(message);
        this.name = 'DatabaseConfigurationError';
        this.code = code;
    }
}

function getConnectionString(variable = 'DATABASE_URL') {
    const connectionString = process.env[variable];
    if (!connectionString) {
        throw new DatabaseConfigurationError(
            'DATABASE_NOT_CONFIGURED',
            `${variable} is required for this database operation.`
        );
    }

    let parsed;
    try {
        parsed = new URL(connectionString);
    } catch {
        throw new DatabaseConfigurationError(
            'DATABASE_CONFIGURATION_INVALID',
            'DATABASE_URL must be a valid PostgreSQL connection URL.'
        );
    }
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) {
        throw new DatabaseConfigurationError(
            'DATABASE_CONFIGURATION_INVALID',
            'DATABASE_URL must point to a PostgreSQL server.'
        );
    }
    return connectionString;
}

function validateConnectionString(connectionString) {
    let parsed;
    try {
        parsed = new URL(connectionString);
    } catch {
        throw new DatabaseConfigurationError(
            'DATABASE_CONFIGURATION_INVALID',
            'The PostgreSQL connection URL is invalid.'
        );
    }
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) {
        throw new DatabaseConfigurationError(
            'DATABASE_CONFIGURATION_INVALID',
            'A PostgreSQL server URL is required.'
        );
    }
    return connectionString;
}

function buildPool(connectionString) {
    const pool = new Pool({
        connectionString: validateConnectionString(connectionString),
        max: 2,
        idleTimeoutMillis: 10_000,
        connectionTimeoutMillis: 5_000,
        statement_timeout: 10_000,
        ...(process.env.NODE_ENV === 'production'
            ? { ssl: { rejectUnauthorized: true } }
            : {})
    });
    pool.on('error', error => {
        console.error(JSON.stringify({
            event: 'database_pool_error',
            code: typeof error?.code === 'string' ? error.code : 'DATABASE_ERROR'
        }));
    });
    return pool;
}

function getPool() {
    if (globalThis[poolKey]) return globalThis[poolKey];
    const pool = buildPool(getConnectionString());
    globalThis[poolKey] = pool;
    return pool;
}

function createDedicatedPool(connectionString) {
    return buildPool(connectionString || getConnectionString('DATABASE_MIGRATION_URL'));
}

async function query(text, values) {
    return getPool().query(text, values);
}

async function withTransaction(callback) {
    const client = await getPool().connect();
    let transactionStarted = false;
    try {
        await client.query('BEGIN');
        transactionStarted = true;
        const result = await callback(client);
        await client.query('COMMIT');
        transactionStarted = false;
        return result;
    } catch (error) {
        if (transactionStarted) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                console.error(JSON.stringify({
                    event: 'database_rollback_failed',
                    code: typeof rollbackError?.code === 'string' ? rollbackError.code : 'DATABASE_ERROR'
                }));
            }
        }
        throw error;
    } finally {
        client.release();
    }
}

module.exports = {
    DatabaseConfigurationError,
    createDedicatedPool,
    getConnectionString,
    getPool,
    query,
    withTransaction
};
