import { afterAll, beforeEach, expect } from 'vitest';
import { main, openStore, readCompanies } from '../index.ts';
import type { Dependencies, RegisterCompany, Store } from '../index.ts';
import { fakeRegister, fakeWebsiteDirectory } from './fake-register.ts';
import { fakeWeb } from './fake-web.ts';
import type { FakeSite } from './fake-web.ts';
import { limits } from './fixtures.ts';
import { testDatabase } from './test-database.ts';

export function databasePerFile() {
  const db = testDatabase();
  // Retain the same name for the file, with fresh state for each scenario.
  beforeEach(async () => {
    await db.drop();
  });
  afterAll(() => db.drop());
  return db;
}

export function fixture(
  database: string,
  companies: RegisterCompany[],
  sites: Record<string, FakeSite> = {},
  candidates: [string, string[]][] = [],
  onRequest?: Parameters<typeof fakeWeb>[1],
) {
  const register = fakeRegister(companies);
  const directory = fakeWebsiteDirectory(new Map(candidates));
  const web = fakeWeb(sites, onRequest);
  const stdout: string[] = [];
  const stderr: string[] = [];
  const controller = new AbortController();
  const deps: Dependencies = {
    database,
    register: register.source,
    websiteDirectory: directory.source,
    network: web.network,
    limits,
    progressIntervalMs: 0,
    signal: controller.signal,
    now: () => new Date('2026-12-24T12:00:00Z'),
    stdout: (line) => stdout.push(line),
    stderr: (line) => stderr.push(line),
  };
  async function run(
    argv = ['run', 'sh'],
    overrides: Partial<Dependencies> = {},
  ) {
    try {
      return await main(argv, { ...deps, ...overrides });
    } finally {
      expect(web.unknownHosts, 'Unexpected fake web hosts').toEqual([]);
    }
  }
  async function read<T>(query: (store: Store) => Promise<T>) {
    const store = await openStore(database);
    try {
      return await query(store);
    } finally {
      await store.close();
    }
  }
  const records = () => read((store) => readCompanies(store, 'SH'));
  return {
    deps,
    run,
    read,
    records,
    register,
    directory,
    web,
    stdout,
    stderr,
    controller,
    async complete(argv?: string[], overrides?: Partial<Dependencies>) {
      expect(await run(argv, overrides), stderr.join('\n')).toBe(0);
      return records();
    },
  };
}
