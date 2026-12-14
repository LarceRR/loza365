import { Client } from 'pg';
import { validateEnvironment } from '../src/config/env.js';
import { runMigrations } from './migrate.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('Database reset is not allowed in production');
}

const environment = validateEnvironment();
const databaseUrl = new URL(environment.DATABASE_URL);
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

if (!localHosts.has(databaseUrl.hostname)) {
  throw new Error(
    'Database reset is allowed only for a local development database',
  );
}

const client = new Client({ connectionString: environment.DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  try {
    await client.query('DROP SCHEMA IF EXISTS public CASCADE');
    await client.query('CREATE SCHEMA public');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
} finally {
  await client.end();
}

await runMigrations();
await import('../prisma/seed.js');
