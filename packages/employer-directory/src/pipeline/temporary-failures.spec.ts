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
const oldDate = new Date('2026-12-24T12:00:00Z');
const newDate = new Date('2026-12-25T12:00:00Z');
const legal = '<a href="/impressum">Impressum</a>';

type Pages = NonNullable<FakeSite['pages']>;

function scenario(pages: Pages) {
  const sites: Record<string, FakeSite> = {
    ...offlineGuesses('quarzwerk', 'quarzwerk-ag'),
    'employer.example': { pages },
  };
  return fixture(db.name, [employer], sites, [[employer.uid!, [home]]]);
}

const identity = `<p>${employer.legalName} ${employer.postcode}</p>`;

test('a legal notice that fails does not verify a website by name and postcode', async () => {
  const f = scenario({
    '/': { body: identity + legal },
    '/impressum': { status: 503 },
  });
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'failed',
      websiteReason: 'server-error',
    }),
  ]);
});

test('a legal notice that fails does not stop a match on the own UID', async () => {
  const f = scenario({
    '/': { body: `<p>${uid}</p>` + legal },
    '/impressum': { status: 503 },
  });
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'verified',
      websiteEvidenceRule: 'uid',
    }),
  ]);
});

test('without a career link, a failed legal notice makes the career check fail and keeps the earlier result', async () => {
  const pages: Pages = {
    '/': { body: uid + careerLink + legal },
    '/impressum': { body: 'Imprint' },
    '/vacancies': { body: 'No open positions.' },
  };
  const f = scenario(pages);
  const [previous] = await f.complete();
  expect(previous.careerOutcome).toBe('found');

  // The legal notice fails and the home page has no career link any more.
  pages['/'] = { body: uid + legal };
  pages['/impressum'] = { status: 503 };
  expect(
    await f.complete(['run', 'SH', '--recheck'], { now: () => newDate }),
  ).toEqual([
    {
      ...previous,
      websiteCheckedAt: newDate,
      careerFailedAt: newDate,
      careerFailedReason: 'server-error',
    },
  ]);
  expect(previous.careerCheckedAt).toEqual(oldDate);

  // The next run retries the career page only.
  pages['/impressum'] = { body: 'Imprint' };
  pages['/'] = { body: uid + careerLink + legal };
  expect(await f.complete(undefined, { now: () => newDate })).toEqual([
    expect.objectContaining({
      careerOutcome: 'found',
      careerCheckedAt: newDate,
      careerFailedAt: null,
    }),
  ]);
});

test('a career link on the pages that were read is used although another page failed', async () => {
  const f = scenario({
    '/': { body: uid + careerLink + legal },
    '/impressum': { status: 503 },
    '/vacancies': { body: 'No open positions.' },
  });
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      careerOutcome: 'found',
      careerPage: home + 'vacancies',
    }),
  ]);
});
