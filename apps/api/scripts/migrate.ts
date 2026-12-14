import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { validateEnvironment } from '../src/config/env.js';

const migrationDirectory = resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../prisma/migrations',
);
const migrationNamePattern = /^\d{4}_[a-z0-9_]+\.sql$/;
const migrationLockId = 365365365;

interface AppliedMigration {
  name: string;
  checksum: string;
}

export async function runMigrations(): Promise<void> {
  const environment = validateEnvironment();
  const client = new Client({ connectionString: environment.DATABASE_URL });
  await client.connect();

  try {
    await client.query('SELECT pg_advisory_lock($1)', [migrationLockId]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS "_loza365_migrations" (
        "name" TEXT PRIMARY KEY,
        "checksum" TEXT NOT NULL,
        "applied_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const files = (await readdir(migrationDirectory))
      .filter((name) => name.endsWith('.sql'))
      .sort();
    files.forEach((name, index) => {
      if (
        !migrationNamePattern.test(name) ||
        !name.startsWith(`${String(index + 1).padStart(4, '0')}_`)
      ) {
        throw new Error(`Invalid migration sequence at ${name}`);
      }
    });

    const appliedMigrations = await client.query<AppliedMigration>(
      'SELECT "name", "checksum" FROM "_loza365_migrations"',
    );
    const migrationNames = new Set(files);
    for (const migration of appliedMigrations.rows) {
      if (!migrationNames.has(migration.name)) {
        throw new Error(`Applied migration file is missing: ${migration.name}`);
      }
    }

    for (const name of files) {
      const sql = (
        await readFile(resolve(migrationDirectory, name), 'utf8')
      ).replace(/\r\n/g, '\n');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const existing = await client.query<AppliedMigration>(
        'SELECT "name", "checksum" FROM "_loza365_migrations" WHERE "name" = $1',
        [name],
      );

      if (existing.rowCount) {
        if (existing.rows[0].checksum !== checksum) {
          throw new Error(`Applied migration was modified: ${name}`);
        }
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO "_loza365_migrations" ("name", "checksum") VALUES ($1, $2)',
          [name, checksum],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
      console.info(`Applied ${name}`);
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [migrationLockId]);
    } finally {
      await client.end();
    }
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await runMigrations();
}
