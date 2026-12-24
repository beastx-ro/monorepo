import { expect, test } from 'vitest';
import { findLegalLink } from '../careers/career-links.ts';
import { parseHtml } from '../web/html.ts';
import type { CrawlSession } from '../web/crawler.ts';
import { normaliseStreets, withoutLegalForm } from '../web/text.ts';
import { verifyWebsite } from './verify.ts';

const link = (href: string, text: string) => ({ href, text });

test('rechtliche hinweise is chosen before the bare word legal, whatever the order', () => {
  const links = [
    link('https://a.example/legal/warranty', 'Garantie'),
    link('https://a.example/rechtliches', 'Rechtliche Hinweise'),
  ];
  expect(findLegalLink(links)).toBe(links[1]);
});

test('the bare word legal is used when nothing else matches', () => {
  const links = [link('https://a.example/x', 'Home'), link('/y', 'Legal')];
  expect(findLegalLink(links)).toBe(links[1]);
  expect(findLegalLink([link('https://a.example/x', 'Home')])).toBeUndefined();
});

test.each([
  ['quarzwerk ag', 'quarzwerk'],
  ['quarzwerk sarl', 'quarzwerk'],
  ['ag', null],
  ['quarzwerk', null],
  ['ag quarzwerk', null],
])('withoutLegalForm(%s)', (name, expected) => {
  expect(withoutLegalForm(name)).toBe(expected);
});

test.each(['Bahnhofstr. 12', 'Bahnhofstraße 12', 'Bahnhofstrasse 12'])(
  'spells %s as strasse',
  (street) => {
    expect(normaliseStreets(street)).toBe('bahnhofstrasse 12');
  },
);

function session(html: string): CrawlSession {
  return {
    visited: [],
    async page(url) {
      return { url, html, page: parseHtml(html, url) };
    },
  };
}

async function ruleFor(street: string | null, body: string) {
  const { check } = await verifyWebsite(
    {
      registerId: '1',
      uid: null,
      legalName: 'Muster GmbH',
      street,
      postcode: null,
    },
    [{ address: 'https://muster.example/', source: 'guess' as const }],
    session(`<body>${body} ${'Wir sind für Sie da. '.repeat(30)}</body>`),
    8,
  );
  return check.outcome === 'verified' || check.outcome === 'group'
    ? check.evidenceRule
    : check.outcome;
}

test('the street line after a c/o line is compared by itself', async () => {
  expect(
    await ruleFor(
      'c/o Beispiel Treuhand AG\nMusterweg 7',
      'Muster GmbH, Musterweg 7, Schaffhausen',
    ),
  ).toBe('name-and-street');
});

test('the street line is found with a Windows line break and a c/o line after it', async () => {
  expect(
    await ruleFor(
      'Musterweg 7\r\nc/o Beispiel Treuhand AG',
      'Muster GmbH, Musterweg 7, Schaffhausen',
    ),
  ).toBe('name-and-street');
});

test.each([
  ['c/o 4 Muster GmbH', 'Muster GmbH, 4 Muster GmbH'],
  ['Postfach 12', 'Muster GmbH, Postfach 12'],
  ['Case postale 12', 'Muster GmbH, Case postale 12'],
  ['Casella postale 12', 'Muster GmbH, Casella postale 12'],
  ['c/o Beispiel AG 5\nPostfach 12', 'Muster GmbH, Postfach 12'],
])('a line such as %s does not count as a street', async (street, body) => {
  expect(await ruleFor(street, body)).toBe('unverified');
});

test('a street line without a house number does not count, even next to a c/o line', async () => {
  expect(
    await ruleFor('c/o Beispiel AG\nMusterweg', 'Muster GmbH, Musterweg'),
  ).toBe('unverified');
});

test('lines are not read as one phrase', async () => {
  expect(
    await ruleFor(
      'c/o Beispiel AG\nMusterweg 7',
      'Muster GmbH, c/o Beispiel AG Musterweg 7',
    ),
  ).toBe('name-and-street');
  expect(
    await ruleFor(
      'Musterweg 7\nHinterhaus 3',
      'Muster GmbH, Musterweg 7 Hinterhaus 3',
    ),
  ).toBe('name-and-street');
  expect(
    await ruleFor(
      'Musterweg 7\nHinterhaus 3',
      'Muster GmbH, Hinterhaus 3 Musterweg 7',
    ),
  ).toBe('name-and-street');
});

test('a company without a street is not verified by street', async () => {
  expect(await ruleFor(null, 'Muster GmbH, Musterweg 7')).toBe('unverified');
});
