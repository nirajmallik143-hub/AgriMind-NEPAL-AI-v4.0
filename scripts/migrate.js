'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createDedicatedPool, getConnectionString } = require('../server/db');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');
const LOCK_ID = 517_110_042;

async function migrate() {
    const connectionString = process.env.DATABASE_MIGRATION_URL
        ? getConnectionString('DATABASE_MIGRATION_URL')
        : getConnectionString('DATABASE_URL');
    const pool = createDedicatedPool(connectionString);
    let client;
    let locked = false;
    try {
        client = await pool.connect();
        await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
        locked = true;
        await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version text PRIMARY KEY,
                applied_at timestamptz NOT NULL DEFAULT now()
            )
        `);

        const files = fs.readdirSync(MIGRATIONS_DIR)
            .filter(file => /^\d{3}_[a-z0-9_-]+\.sql$/.test(file))
            .sort();
        for (const file of files) {
            const applied = await client.query(
                'SELECT 1 FROM schema_migrations WHERE version = $1',
                [file]
            );
            if (applied.rowCount > 0) continue;

            await client.query('BEGIN');
            try {
                const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
                await client.query(sql);
                await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
                await client.query('COMMIT');
                console.log(`Applied migration ${file}`);
            } catch (error) {
                try {
                    await client.query('ROLLBACK');
                } catch (rollbackError) {
                    console.error(JSON.stringify({
                        event: 'migration_rollback_failed',
                        code: typeof rollbackError?.code === 'string' ? rollbackError.code : 'DATABASE_ERROR'
                    }));
                }
                throw error;
            }
        }
    } finally {
        if (locked && client) {
            try {
                await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]);
            } catch (error) {
                console.error(JSON.stringify({
                    event: 'migration_unlock_failed',
                    code: typeof error?.code === 'string' ? error.code : 'DATABASE_ERROR'
                }));
            }
        }
        client?.release();
        await pool.end();
    }
}

migrate().catch(error => {
    console.error(JSON.stringify({
        event: 'migration_failed',
        code: typeof error?.code === 'string' ? error.code : 'DATABASE_ERROR'
    }));
    process.exitCode = 1;
});
