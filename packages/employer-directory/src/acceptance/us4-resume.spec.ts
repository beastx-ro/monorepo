import { expect, test } from 'vitest';
import { readAllCompanies, readRuns, readSummary } from '../index.ts';
import { deferred } from '../testing/deferred.ts';
import { databasePerFile, fixture } from '../testing/acceptance.ts';
import {
  careerLink,
  company,
  home,
  offlineGuesses,
  uid,
} from '../testing/fixtures.ts';
import type { FakeSite } from '../testing/fake-web.ts';

const db = databasePerFile();
const first = company();
const second = company(2);
const oldDate = new Date('2026-12-24T12:00:00Z');
const newDate = new Date('2026-12-25T12:00:00Z');
const firstPages = () => ({
  '/': { body: uid + careerLink },
  '/vacancies': { body: 'No open positions.' },
});

function scenario(
  companies = [first],
  onRequest?: Parameters<typeof fixture>[4],
) {
  const sites: Record<string, FakeSite> = {
    ...offlineGuesses(
      'quarzwerk',
      'quarzwerk-ag',
      'felsbogen',
      'felsbogen-ag',
      'mondfalz',
      'mondfalz-ag',
    ),
    'employer.example': { pages: firstPages() },
    'second.example': { pages: { '/': { body: second.uid! } } },
  };
  const f = fixture(
    db.name,
    companies,
    sites,
    [
      [first.uid!, [home]],
      [second.uid!, ['https://second.example/']],
    ],
    onRequest,
  );
  return { ...f, sites };
}

test('US4/AC1: resumes the pending company without repeating the completed company', async () => {
  const f = scenario([first, second]);
  f.sites['second.example'].pages!['/'] = { hang: true };
  expect(
    await f.run(undefined, {
      stderr: (line) => {
        if (/^SH: 1 done, 1 left, 0 failed/.test(line)) f.controller.abort();
      },
    }),
  ).toBe(130);
  expect(await f.records()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        registerId: first.registerId,
        websiteOutcome: 'verified',
        careerOutcome: 'found',
      }),
      expect.objectContaining({
        registerId: second.registerId,
        websiteOutcome: null,
      }),
    ]),
  );
  f.sites['second.example'].pages!['/'] = { body: second.uid! };
  f.web.requests.length = 0;
  await f.complete(undefined, { signal: new AbortController().signal });
  expect(f.web.requests.map(({ host }) => host)).toContain('second.example');
  expect(f.web.requests.map(({ host }) => host)).not.toContain(
    'employer.example',
  );
  expect(await f.read((store) => readRuns(store, 'SH'))).toMatchObject([
    { status: 'completed', companiesToCheck: 1, companiesDone: 1 },
    { status: 'interrupted', companiesToCheck: 2, companiesDone: 1 },
  ]);
});

test('US4/AC1: an interruption during career search keeps the website and resumes career only', async () => {
  let interrupt = true;
  const f = scenario([first], ({ url }) => {
    if (interrupt && url.pathname === '/vacancies') f.controller.abort();
  });
  expect(await f.run()).toBe(130);
  expect(await f.records()).toEqual([
    expect.objectContaining({
      website: home,
      websiteOutcome: 'verified',
      websiteCheckedAt: oldDate,
      careerOutcome: null,
    }),
  ]);
  interrupt = false;
  f.sites['employer.example'].pages!['/'] = { body: careerLink };
  expect(
    await f.complete(undefined, {
      signal: new AbortController().signal,
      now: () => newDate,
    }),
  ).toEqual([
    expect.objectContaining({
      websiteCheckedAt: oldDate,
      careerOutcome: 'found',
      careerCheckedAt: newDate,
    }),
  ]);
});

test('US4/AC2: imports new companies, updates details, retains removals and excludes them from summaries', async () => {
  const f = scenario([first, second]);
  await f.complete();
  f.register.state.companies = [
    { ...first, street: 'Musterweg 8', purpose: null },
    company(3),
  ];
  const records = await f.complete();
  expect(records).toHaveLength(2);
  expect(records).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        registerId: '1',
        street: 'Musterweg 8',
        purpose: null,
      }),
      expect.objectContaining({ registerId: '3', websiteOutcome: 'not-found' }),
    ]),
  );
  expect(await f.read((store) => readAllCompanies(store, 'SH'))).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        registerId: '2',
        registered: false,
        websiteOutcome: 'verified',
      }),
    ]),
  );
  expect(await f.read((store) => readSummary(store, 'SH'))).toMatchObject({
    companies: 2,
    website: { verified: 1 },
  });
});

test('US4/AC3: full recheck revisits every eligible company and replaces completed results with nothing found', async () => {
  const f = scenario([
    first,
    second,
    company(3, { legalName: 'Mondfalz AG in Liquidation' }),
  ]);
  await f.complete();
  f.sites['employer.example'].pages = {};
  f.sites['second.example'].pages = {};
  f.web.requests.length = 0;
  expect(
    await f.complete(['run', 'sh', '--recheck'], { now: () => newDate }),
  ).toEqual(
    expect.arrayContaining([
      ...['1', '2'].map((registerId) =>
        expect.objectContaining({
          registerId,
          website: null,
          websiteOutcome: 'not-found',
          websiteCheckedAt: newDate,
          careerOutcome: null,
        }),
      ),
      expect.objectContaining({
        registerId: '3',
        inLiquidation: true,
        websiteOutcome: null,
      }),
    ]),
  );
  expect(
    f.web.requests
      .filter(({ path }) => path === '/')
      .map(({ host }) => host)
      .sort(),
  ).toEqual(['employer.example', 'second.example']);
});

test.each([
  ['legal name', { legalName: 'Quarzwerk Neue AG' }],
  ['street', { street: 'Neuweg 3' }],
  ['postcode', { postcode: '8201' }],
])(
  'US4/AC4: rechecks website and career when the %s changes',
  async (_field, change) => {
    const f = scenario();
    await f.complete();
    f.register.state.companies = [{ ...first, ...change }];
    f.web.requests.length = 0;
    expect(await f.complete(undefined, { now: () => newDate })).toEqual([
      expect.objectContaining({
        ...change,
        websiteOutcome: 'verified',
        websiteCheckedAt: newDate,
        careerOutcome: 'found',
        careerCheckedAt: newDate,
      }),
    ]);
    expect(f.web.requests.map(({ path }) => path)).toEqual(
      expect.arrayContaining(['/', '/vacancies']),
    );
  },
);

test('US4/AC5: retains website and career results and original dates on a failed website recheck, then retries', async () => {
  const f = scenario();
  const [previous] = await f.complete();
  f.sites['employer.example'].pages!['/'] = { hang: true };
  expect(
    await f.complete(['run', 'SH', '--recheck'], { now: () => newDate }),
  ).toEqual([
    {
      ...previous,
      websiteFailedAt: newDate,
      websiteFailedReason: 'timeout',
    },
  ]);
  f.sites['employer.example'].pages = firstPages();
  expect(await f.complete(undefined, { now: () => newDate })).toEqual([
    expect.objectContaining({
      websiteCheckedAt: newDate,
      websiteFailedAt: null,
      websiteFailedReason: null,
    }),
  ]);
});

test('US4/AC5: retains the prior career result on timeout, then retries career without re-verifying', async () => {
  const f = scenario();
  await f.complete();
  f.sites['employer.example'].pages!['/vacancies'] = { hang: true };
  expect(
    await f.complete(['run', 'SH', '--recheck'], { now: () => newDate }),
  ).toEqual([
    expect.objectContaining({
      careerOutcome: 'found',
      careerPage: home + 'vacancies',
      careerCheckedAt: oldDate,
      careerFailedAt: newDate,
      careerFailedReason: 'timeout',
    }),
  ]);
  f.sites['employer.example'].pages!['/'] = { body: careerLink };
  f.sites['employer.example'].pages!['/vacancies'] = {
    body: 'No open positions.',
  };
  const retriedDate = new Date('2026-12-26T12:00:00Z');
  expect(await f.complete(undefined, { now: () => retriedDate })).toEqual([
    expect.objectContaining({
      websiteOutcome: 'verified',
      websiteCheckedAt: newDate,
      careerOutcome: 'found',
      careerCheckedAt: retriedDate,
      careerFailedAt: null,
      careerFailedReason: null,
    }),
  ]);
});

test.each(['SH', 'ZH'] as const)(
  'Edge: refuses a concurrent %s run while SH is active without reading its register or writing a run',
  async (canton) => {
    const entered = deferred();
    const release = deferred();
    const f = scenario();
    const active = f.run(undefined, {
      register: {
        async listCompanies() {
          entered.resolve();
          await release.promise;
          return [];
        },
      },
    });
    try {
      await Promise.race([
        entered.promise,
        active.then((code) => {
          throw new Error(`Active run ended before the register: ${code}`);
        }),
      ]);
      expect(await f.run(['run', canton]), f.stderr.join('\n')).toBe(1);
      expect(f.stderr.at(-1)?.trim()).toBe(
        `${canton}: another run is in progress`,
      );
      expect(f.register.state.calls).toBe(0);
    } finally {
      release.resolve();
      await active;
    }
    expect(await f.read((store) => readRuns(store, 'SH'))).toMatchObject([
      { status: 'completed' },
    ]);
    expect(await f.read((store) => readRuns(store, 'ZH'))).toEqual([]);
  },
);

test.each(['SH', 'ZH'] as const)(
  'Edge: marks an abandoned SH run interrupted when the next run is for %s',
  async (canton) => {
    const f = scenario([]);
    await f.complete();
    const [abandoned] = await f.read((store) => readRuns(store, 'SH'));
    const client = await db.connect();
    try {
      await client.query(
        "UPDATE runs SET status = 'running', ended_at = NULL WHERE canton = 'SH'",
      );
    } finally {
      await client.end();
    }
    await f.complete(['run', canton], { now: () => newDate });
    const interrupted = {
      id: abandoned!.id,
      status: 'interrupted',
      endedAt: newDate,
    };
    expect(await f.read((store) => readRuns(store, 'SH'))).toMatchObject(
      canton === 'SH' ? [{ status: 'completed' }, interrupted] : [interrupted],
    );
    expect((await f.read((store) => readRuns(store, canton)))[0]).toMatchObject(
      {
        status: 'completed',
      },
    );
  },
);
