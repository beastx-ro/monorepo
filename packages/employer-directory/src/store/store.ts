import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

export interface Store {
  close(): Promise<void>;
}

const MIGRATION_LOCK = 7_283_401;
const DATABASE_MISSING = '3D000';
const DATABASE_EXISTS = '42P04';

class PostgresStore implements Store {
  readonly pool: pg.Pool;
  readonly database: string;

  constructor(database: string) {
    this.database = database;
    this.pool = new pg.Pool({ database, max: 10 });
    // A connection dropped by the server must not crash the process; the next query reports the problem.
    this.pool.on('error', () => undefined);
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}

/** The connection pool of a store made by `openStore`. */
export function poolOf(store: Store): pg.Pool {
  if (!(store instanceof PostgresStore))
    throw new TypeError('Expected a store made by openStore');
  return store.pool;
}

export function databaseOf(store: Store): string {
  if (!(store instanceof PostgresStore))
    throw new TypeError('Expected a store made by openStore');
  return store.database;
}

async function createDatabase(database: string): Promise<void> {
  const client = new pg.Client({ database: 'postgres' });
  await client.connect();
  try {
    await client.query(`CREATE DATABASE "${database.replaceAll('"', '""')}"`);
  } catch (error) {
    if ((error as { code?: string }).code !== DATABASE_EXISTS) throw error;
  } finally {
    await client.end();
  }
}

async function migrate(pool: pg.Pool): Promise<void> {
  const directory = new URL('./migrations/', import.meta.url);
  const files = (await readdir(directory))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY,
      applied_at timestamptz NOT NULL
    )`);
    const applied = new Set(
      (
        await client.query<{ version: string }>(
          'SELECT version FROM schema_migrations',
        )
      ).rows.map((row) => row.version),
    );
    for (const file of files) {
      const version = file.replace(/\.sql$/, '');
      if (applied.has(version)) continue;
      await client.query(await readFile(new URL(file, directory), 'utf8'));
      await client.query(
        'INSERT INTO schema_migrations (version, applied_at) VALUES ($1, now())',
        [version],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Creates the database if needed and applies migrations. */
export async function openStore(database: string): Promise<Store> {
  const store = new PostgresStore(database);
  try {
    try {
      await migrate(store.pool);
    } catch (error) {
      if ((error as { code?: string }).code !== DATABASE_MISSING) throw error;
      await createDatabase(database);
      await migrate(store.pool);
    }
  } catch (error) {
    await store.close().catch(() => undefined);
    throw error;
  }
  return store;
}

/** A connection of its own that holds a session-level advisory lock for the canton while it is open. */
export async function lockCanton(
  store: Store,
  canton: string,
): Promise<pg.Client | null> {
  const client = new pg.Client({ database: databaseOf(store) });
  client.on('error', () => undefined);
  await client.connect();
  const { rows } = await client.query<{ locked: boolean }>(
    'SELECT pg_try_advisory_lock(hashtext($1), hashtext($2)) AS locked',
    ['employer-directory', canton],
  );
  if (rows[0]?.locked) return client;
  await client.end();
  return null;
}
