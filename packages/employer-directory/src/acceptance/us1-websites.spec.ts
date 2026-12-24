import { expect, test } from 'vitest';
import { databasePerFile, fixture } from '../testing/acceptance.ts';
import { company, home, offlineGuesses, uid } from '../testing/fixtures.ts';
import type { FakePage } from '../testing/fake-web.ts';

const db = databasePerFile();
const first = company();
const guesses = offlineGuesses('quarzwerk', 'quarzwerk-ag');

test('US1/AC1: imports every legal form with register details exactly once and only for the requested canton', async () => {
  const second = company(2, {
    legalName: 'Felsbogen GmbH',
    legalFormCode: '0107',
    legalFormName: 'GmbH',
    street: null,
    postcode: null,
    locality: null,
    purpose: null,
    uid: null,
  });
  const third = company(3, {
    legalName: 'Mondfalz Verein',
    legalFormCode: '0109',
    legalFormName: 'Verein',
  });
  const f = fixture(
    db.name,
    [first, second, third, company(4, { canton: 'ZH' })],
    {
      ...guesses,
      ...offlineGuesses(
        'felsbogen',
        'felsbogen-gmbh',
        'mondfalz',
        'mondfalz-verein',
      ),
    },
  );
  await f.complete();
  const records = await f.complete();
  expect(records).toHaveLength(3);
  for (const { legalFormName, municipalityName, ...fields } of [
    first,
    second,
    third,
  ]) {
    expect(
      records.find(({ registerId }) => registerId === fields.registerId),
    ).toMatchObject({
      ...fields,
      legalForm: legalFormName,
      municipality: municipalityName,
    });
  }
  expect(await f.run(['summary', 'ZH'])).toBe(1);
});

test.each([
  ['/', ''],
  ['/legal', 'Legal notice'],
  ['/contact', 'Contact'],
])(
  'US1/AC2: verifies the UID and stores evidence from %s',
  async (path, label) => {
    const pages: Record<string, FakePage> = {
      '/': { body: `<a href="${path}">${label}</a>` },
    };
    pages[path] = { body: `<p>${uid} MWST</p>` };
    const f = fixture(db.name, [first], { 'employer.example': { pages } }, [
      [first.uid!, [home]],
    ]);
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        website: home,
        websiteOutcome: 'verified',
        websiteEvidencePage: new URL(path, home).href,
        websiteEvidenceRule: 'uid',
        websiteSource: 'wikidata',
        websiteCheckedAt: f.deps.now(),
      }),
    ]);
  },
);

test.each([
  ['US1/AC3', 'Quarzwerk AG · 8200', '', 'verified', home, 'name-and-postcode'],
  [
    'US1/AC4',
    'Quarzwerk AG · 8200',
    'CHE-000.000.002',
    'group',
    home,
    'name-and-postcode-other-uid',
  ],
  ['US1/AC5', 'Quarzwerk AG · 8201', '', 'unverified', null, null],
])(
  '%s: stores the outcome of the name and postcode check (%s; %s)',
  async (_id, body, otherUid, outcome, website, rule) => {
    const f = fixture(
      db.name,
      [first],
      {
        ...guesses,
        'employer.example': {
          pages: {
            '/': { body: `<p>${body}</p><a href="/contact">Contact</a>` },
            '/contact': { body: otherUid },
          },
        },
      },
      [[first.uid!, [home]]],
    );
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        websiteOutcome: outcome,
        website,
        websiteCheckedAddress: home,
        websiteEvidenceRule: rule,
        websiteEvidencePage: rule ? home : null,
      }),
    ]);
  },
);

test('US1/AC6: retains a company with no reachable candidate', async () => {
  const f = fixture(db.name, [first], guesses);
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      registerId: first.registerId,
      website: null,
      websiteOutcome: 'not-found',
    }),
  ]);
});

test.each(['in Liquidation', 'en liquidation', 'in liquidazione'])(
  'US1/AC7: imports a company marked %s and performs no website or career work',
  async (suffix) => {
    const f = fixture(
      db.name,
      [{ ...first, legalName: `${first.legalName} ${suffix}` }],
      {},
      [[first.uid!, [home]]],
    );
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        registerId: first.registerId,
        inLiquidation: true,
        websiteOutcome: null,
        careerOutcome: null,
      }),
    ]);
    expect(f.web.requests).toEqual([]);
    expect(f.web.lookups).toEqual([]);
  },
);
