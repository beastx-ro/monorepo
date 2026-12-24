import { expect, test } from 'vitest';
import { findLegalLink } from '../careers/career-links.ts';
import { normaliseStreets, withoutLegalForm } from '../web/text.ts';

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
