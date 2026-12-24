import { expect, test } from 'vitest';
import { readRuns } from '../index.ts';
import type { FakeSite } from '../testing/fake-web.ts';
import { databasePerFile, fixture } from '../testing/acceptance.ts';
import {
  careerLink,
  company,
  home,
  offlineGuesses,
  uid,
} from '../testing/fixtures.ts';

const db = databasePerFile();

/** Ends the connection that holds the advisory lock of the employer directory. */
async function killLockConnection() {
  const client = await db.connect();
  try {
    await client.query(
      `SELECT pg_terminate_backend(pid) FROM pg_locks
       WHERE locktype = 'advisory' AND granted AND database = (SELECT oid FROM pg_database WHERE datname = $1)`,
      [db.name],
    );
  } finally {
    await client.end();
  }
}

test('a run stops without more checks or results when its lock is lost', async () => {
  let killed = false;
  // Pages answer only when the request is aborted, so no check can finish
  // before the run has noticed the lost lock. The second run gets normal pages.
  const sites: Record<string, FakeSite> = {
    ...offlineGuesses('quarzwerk', 'quarzwerk-ag', 'felsbogen', 'felsbogen-ag'),
    'employer.example': {
      pages: {
        '/': { body: uid + careerLink, hang: true },
        '/vacancies': { body: 'No open positions.', hang: true },
      },
    },
    'second.example': {
      pages: { '/': { body: 'CHE-000.000.002', hang: true } },
    },
  };
  const f = fixture(
    db.name,
    [company(), company(2)],
    sites,
    [
      ['CHE000000001', [home]],
      ['CHE000000002', ['https://second.example/']],
    ],
    () => {
      if (killed) return;
      killed = true;
      void killLockConnection();
    },
  );
  expect(await f.run()).toBe(1);
  expect(f.stderr.join('\n')).toMatch(/^SH: stopped: .*lock.*lost/m);
  expect(f.stderr.join('\n')).not.toContain('SH: finished');
  const rows = await f.records();
  expect(rows.filter((row) => row.websiteOutcome !== null)).toHaveLength(0);
  expect((await f.read((store) => readRuns(store, 'SH')))[0].status).not.toBe(
    'completed',
  );
  // The canton can be run again once the old run is gone.
  for (const site of Object.values(sites)) {
    for (const page of Object.values(site.pages ?? {})) page.hang = false;
  }
  expect(await f.run()).toBe(0);
});
