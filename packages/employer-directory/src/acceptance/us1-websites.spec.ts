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

const allGuesses = offlineGuesses(
  'quarzwerk',
  'quarzwerk-ag',
  'quarzwerk-gmbh',
  'quarzwerk-sarl',
);

function streetFixture(
  pages: Record<string, FakePage>,
  overrides: Parameters<typeof company>[1] = {},
) {
  return fixture(
    db.name,
    [company(1, overrides)],
    { ...allGuesses, 'employer.example': { pages } },
    [[first.uid!, [home]]],
  );
}

// [description, legal name, street, text of the page]
const streetEvidence: [string, string, string, string][] = [
  [
    'legal name and street with number',
    'Quarzwerk AG',
    'Musterweg 7',
    'Quarzwerk AG, Musterweg 7',
  ],
  [
    'name without AG, street and postcode',
    'Quarzwerk AG',
    'Musterweg 7',
    'Quarzwerk, Musterweg 7, 8200 Schaffhausen',
  ],
  [
    'name without GmbH, street and postcode',
    'Quarzwerk GmbH',
    'Musterweg 7',
    'Quarzwerk · Musterweg 7 · 8200',
  ],
  [
    'name without Sàrl, postcode before street',
    'Quarzwerk Sàrl',
    'Musterweg 7',
    'Quarzwerk, 8200, Musterweg 7',
  ],
  [
    'register "strasse", page "str."',
    'Quarzwerk AG',
    'Bahnhofstrasse 12',
    'Quarzwerk AG, Bahnhofstr. 12',
  ],
  [
    'register "str.", page "straße"',
    'Quarzwerk AG',
    'Bahnhofstr. 12',
    'Quarzwerk AG, Bahnhofstraße 12',
  ],
  [
    'register "straße", page "strasse"',
    'Quarzwerk AG',
    'Bahnhofstraße 12',
    'Quarzwerk AG, Bahnhofstrasse 12',
  ],
];

test.each(streetEvidence)(
  'US1/AC3: verifies by name and street, with no UID (%s)',
  async (_what, legalName, street, text) => {
    const f = streetFixture(
      { '/': { body: `<p>${text}</p>` } },
      { legalName, street },
    );
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        websiteOutcome: 'verified',
        website: home,
        websiteEvidenceRule: 'name-and-street',
        websiteEvidencePage: home,
      }),
    ]);
  },
);

test.each(streetEvidence)(
  'US1/AC4: stores a group website when name and street are shown with only other UIDs (%s)',
  async (_what, legalName, street, text) => {
    const f = streetFixture(
      {
        '/': { body: `<p>${text}</p><a href="/contact">Contact</a>` },
        '/contact': { body: 'CHE-000.000.002' },
      },
      { legalName, street },
    );
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        websiteOutcome: 'group',
        website: home,
        websiteEvidenceRule: 'name-and-street-other-uid',
        websiteEvidencePage: home,
      }),
    ]);
  },
);

test('US1/AC3: the evidence page is the page that shows name and street together', async () => {
  const f = streetFixture({
    '/': { body: '<a href="/legal">Impressum</a>' },
    '/legal': { body: 'Quarzwerk AG, Musterweg 7' },
  });
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'verified',
      websiteEvidenceRule: 'name-and-street',
      websiteEvidencePage: new URL('/legal', home).href,
    }),
  ]);
});

test('US1/AC3: name and postcode on a page keep the rule name-and-postcode', async () => {
  const f = streetFixture({
    '/': { body: 'Quarzwerk AG, Musterweg 7, 8200 Schaffhausen' },
  });
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'verified',
      websiteEvidenceRule: 'name-and-postcode',
    }),
  ]);
});

test('US1/AC3: the company UID wins over name and street', async () => {
  const f = streetFixture({
    '/': { body: `Quarzwerk AG, Musterweg 7 ${uid}` },
  });
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'verified',
      websiteEvidenceRule: 'uid',
    }),
  ]);
});

// [description, text of the home page, text of the contact page]
const notEvidence: [string, string, string][] = [
  ['a street without a house number', 'Quarzwerk AG, Musterweg', ''],
  ['another house number', 'Quarzwerk AG, Musterweg 9', ''],
  ['a longer house number', 'Quarzwerk AG, Musterweg 70', ''],
  ['another street with the same number', 'Quarzwerk AG, Dorfweg 7', ''],
  [
    'the name without its legal form and only the postcode',
    'Quarzwerk, 8200',
    '',
  ],
  [
    'the name without its legal form and only the street',
    'Quarzwerk, Musterweg 7',
    '',
  ],
  [
    'the name without its legal form, a street without number and the postcode',
    'Quarzwerk, Musterweg, 8200',
    '',
  ],
  [
    'the name without its legal form, another number and the postcode',
    'Quarzwerk, Musterweg 9, 8200',
    '',
  ],
  [
    'the street with number but not the name',
    'Musterweg 7, 8200 Schaffhausen',
    '',
  ],
  [
    'another company at the same address',
    'Felsbogen AG, Musterweg 7, 8200',
    '',
  ],
  ['name and street on different pages', 'Quarzwerk AG', 'Musterweg 7'],
  [
    'the name on one page and the postcode and street on another',
    'Quarzwerk',
    'Musterweg 7, 8200',
  ],
];

test.each(notEvidence)(
  'US1/AC5: stores unverified when the page shows %s',
  async (_what, homeText, contactText) => {
    const f = streetFixture({
      '/': { body: `<p>${homeText}</p><a href="/contact">Contact</a>` },
      '/contact': { body: contactText },
    });
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        websiteOutcome: 'unverified',
        website: null,
        websiteEvidenceRule: null,
        websiteEvidencePage: null,
      }),
    ]);
  },
);

test('US1/AC5: a company without a street gets no street evidence', async () => {
  const f = streetFixture(
    { '/': { body: 'Quarzwerk, Musterweg 7' } },
    { street: null, postcode: null },
  );
  expect(await f.complete()).toEqual([
    expect.objectContaining({ websiteOutcome: 'unverified' }),
  ]);
});

test('FR-005: reads the page linked as Impressum rather than an earlier link with only /legal/ in its path', async () => {
  const f = streetFixture({
    '/': {
      body: `<a href="/legal/warranty">Garantie</a><a href="/impressum">Impressum</a>`,
    },
    '/legal/warranty': { body: 'Warranty terms.' },
    '/impressum': { body: uid },
  });
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'verified',
      websiteEvidenceRule: 'uid',
      websiteEvidencePage: new URL('/impressum', home).href,
    }),
  ]);
  expect(f.web.requests.map(({ path }) => path)).not.toContain(
    '/legal/warranty',
  );
});

test('FR-005: a link that only says legal is still read when no other link matches', async () => {
  const f = streetFixture({
    '/': { body: '<a href="/terms">Legal</a>' },
    '/terms': { body: uid },
  });
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'verified',
      websiteEvidencePage: new URL('/terms', home).href,
    }),
  ]);
});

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
