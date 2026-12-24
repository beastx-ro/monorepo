import { expect, test } from 'vitest';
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
const employer = company();
const workday = 'https://fixture.myworkdayjobs.com/jobs';

function careers(
  body: string,
  page = 'There are no open positions.',
  extra: Record<string, FakeSite> = {},
  identity = uid,
) {
  return fixture(
    db.name,
    [employer],
    {
      ...offlineGuesses('quarzwerk', 'quarzwerk-ag'),
      'employer.example': {
        pages: {
          '/': { body: `<p>${identity}</p>${body}` },
          '/open': { body: page },
          '/vacancies': { body: page },
        },
      },
      ...extra,
    },
    [[employer.uid!, [home]]],
  );
}

test.each(['Karriere', 'Carrières', 'Lavora con noi', 'Work with us'])(
  'US2/AC1: stores the career page linked as "%s" even with no openings',
  async (label) => {
    const f = careers(`<a href="/open">${label}</a>`);
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        careerOutcome: 'found',
        careerPage: home + 'open',
      }),
    ]);
  },
);

test('US2/AC2: stores the final address after a cross-domain redirect', async () => {
  const f = careers(careerLink, '', {
    'employer.example': {
      pages: {
        '/': { body: uid + careerLink },
        '/vacancies': {
          status: 302,
          headers: { location: 'https://parent.example/open' },
        },
      },
    },
    'parent.example': {
      pages: { '/open': { body: 'We have no current openings.' } },
    },
  });
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      careerOutcome: 'found',
      careerPage: 'https://parent.example/open',
    }),
  ]);
});

test.each([
  ['hosting', `<a href="${workday}">Careers</a>`, 'No open jobs', workday],
  [
    'embedding',
    careerLink,
    `<iframe src="${workday}"></iframe>`,
    home + 'vacancies',
  ],
  ['linking', careerLink, `<a href="${workday}">Apply</a>`, home + 'vacancies'],
])(
  'US2/AC3: recognises a platform when the career page uses %s',
  async (_kind, link, body, address) => {
    const f = careers(link, body, {
      'fixture.myworkdayjobs.com': { pages: { '/jobs': { body } } },
    });
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        careerOutcome: 'found',
        careerPage: address,
        careerPlatform: 'workday',
      }),
    ]);
  },
);

test('US2/AC4: reports an unsupported platform as not recognised', async () => {
  const f = careers(
    careerLink,
    '<a href="https://apply.example/open">Apply</a>',
  );
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      careerOutcome: 'found',
      careerPlatform: 'not-recognised',
    }),
  ]);
});

test('US2/AC5: retains a verified company without a career page', async () => {
  const f = careers('<a href="/services">Services</a>');
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      registerId: employer.registerId,
      websiteOutcome: 'verified',
      careerOutcome: 'not-found',
      careerPage: null,
    }),
  ]);
});

test('US2/AC6: finds a group website career page and its platform', async () => {
  const f = careers(
    careerLink,
    `<iframe src="${workday}"></iframe>`,
    {},
    'Quarzwerk AG · 8200 · CHE-000.000.002',
  );
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'group',
      careerPage: home + 'vacancies',
      careerOutcome: 'found',
      careerPlatform: 'workday',
    }),
  ]);
});

test('US2/AC7: never visits the career link on an unverified candidate', async () => {
  const f = careers(careerLink, 'No vacancies', {}, 'An unrelated business');
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'unverified',
      careerOutcome: null,
      careerPage: null,
    }),
  ]);
  expect(f.web.requests.map(({ path }) => path)).not.toContain('/vacancies');
});

test('US2/AC1: ranks a career overview above a jobs list and apprenticeship links', async () => {
  const f = careers(
    '<a href="/apprentice">Lehrstellen</a><a href="/vacancies">Jobs</a><a href="/open">Karriere</a>',
  );
  expect(await f.complete()).toEqual([
    expect.objectContaining({ careerPage: home + 'open' }),
  ]);
  expect(f.web.requests.map(({ path }) => path)).not.toContain('/vacancies');
});
