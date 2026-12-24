import { expect, test } from 'vitest';
import { detectPlatform, PLATFORM_NAMES } from '../index.ts';

test.each([
  ['refline', 'Refline', 'jobs.refline.ch'],
  ['umantis', 'Umantis', 'jobs.umantis.com'],
  ['successfactors', 'SuccessFactors', 'jobs.sapsf.eu'],
  ['workday', 'Workday', 'jobs.myworkdayjobs.com'],
  ['softgarden', 'softgarden', 'jobs.softgarden.de'],
  ['teamtailor', 'Teamtailor', 'jobs.teamtailor.com'],
  ['personio', 'Personio', 'jobs.personio.de'],
  ['smartrecruiters', 'SmartRecruiters', 'jobs.smartrecruiters.com'],
  ['greenhouse', 'Greenhouse', 'boards.greenhouse.io'],
  ['lever', 'Lever', 'jobs.lever.co'],
] as const)(
  'recognises %s by its host and exposes its display name',
  (code, name, host) => {
    expect(
      detectPlatform({ address: `https://${host}/fixture`, html: '' }),
    ).toBe(code);
    expect(PLATFORM_NAMES[code]).toBe(name);
  },
);

test('recognises script embeds and prefers page host, then iframe, script, and link hosts', () => {
  const address = 'https://employer.example/';
  const frame = '<iframe src="https://jobs.lever.co/fixture"></iframe>';
  const script = '<script src="https://jobs.personio.de/fixture"></script>';
  const link = '<a href="https://jobs.refline.ch/fixture">Apply</a>';
  expect(
    detectPlatform({
      address: 'https://jobs.umantis.com/fixture',
      html: frame + script + link,
    }),
  ).toBe('umantis');
  expect(detectPlatform({ address, html: link + script + frame })).toBe(
    'lever',
  );
  expect(detectPlatform({ address, html: link + script })).toBe('personio');
});

test('returns null when the page has no supported host, including a lookalike suffix', () => {
  expect(
    detectPlatform({
      address: 'https://jobs.lever.co.example/',
      html: '<p>Workday</p>',
    }),
  ).toBeNull();
});
