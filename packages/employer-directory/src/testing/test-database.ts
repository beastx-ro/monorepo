import { randomUUID } from 'node:crypto';
import pg from 'pg';

export function testDatabase() {
  const name = `employer_directory_test_${randomUUID().replaceAll('-', '')}`;

  async function admin<T>(operation: (client: pg.Client) => Promise<T>) {
    const client = new pg.Client({ database: 'postgres' });
    await client.connect();
    try {
      return await operation(client);
    } finally {
      await client.end();
    }
  }

  return {
    name,
    async create() {
      await admin((client) => client.query(`CREATE DATABASE "${name}"`));
    },
    async drop() {
      await admin((client) =>
        client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`),
      );
    },
    async exists() {
      return admin(async (client) => {
        const result = await client.query(
          'SELECT 1 FROM pg_database WHERE datname = $1',
          [name],
        );
        return result.rowCount === 1;
      });
    },
    async connect() {
      const client = new pg.Client({ database: name });
      await client.connect();
      return client;
    },
  };
}
