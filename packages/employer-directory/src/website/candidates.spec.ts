import { expect, test } from 'vitest';
import { candidatesFor, guessCandidates } from '../index.ts';

const name = (
  legalName: string,
  municipalityName = 'Schaffhausen',
  locality = municipalityName,
) => ({
  legalName,
  municipalityName,
  locality,
});
const url = (host: string) => `https://${host}/`;

test('guesses one-word names with the full form and TLD preference in order', () => {
  expect(guessCandidates(name('Refline AG'))).toEqual(
    [
      'refline.ch',
      'refline-ag.ch',
      'refline.swiss',
      'refline-ag.swiss',
      'refline.com',
      'refline-ag.com',
    ].map(url),
  );
});

test('guesses both umlaut spellings and short names without their place', () => {
  const results = guessCandidates(name('Müller Metallbau Schaffhausen AG'));
  expect(results).toHaveLength(15);
  expect(results[0]).toBe(url('muellermetallbauschaffhausen.ch'));
  expect(results).toContain(url('mullermetallbauschaffhausen.ch'));
  expect(results.slice(-4)).toEqual(
    [
      'muellermetallbau.ch',
      'mueller-metallbau.ch',
      'mullermetallbau.ch',
      'muller-metallbau.ch',
    ].map(url),
  );
});

test('guesses every ampersand expansion in order and a short form without the last word', () => {
  const results = guessCandidates(name('Dupont & Fils SA'));
  expect(results).toHaveLength(18);
  expect(results.slice(0, 10)).toEqual(
    ['und', 'et', 'e', 'and', ''].flatMap((word) => [
      url(`dupont${word}fils.ch`),
      url(['dupont', word, 'fils'].filter(Boolean).join('-') + '.ch'),
    ]),
  );
  expect(results.at(-1)).toBe(url('dupont.ch'));
});

test('caps the mixed umlaut and ampersand candidates at 30 after de-duplication', () => {
  const results = guessCandidates(name('Müller & Söhne Metallbau AG'));
  expect(results).toHaveLength(30);
  expect(new Set(results).size).toBe(30);
  expect(results[0]).toBe(url('muellerundsoehnemetallbau.ch'));
  expect(results.at(-1)).toBe(url('mullerundsohne.ch'));
});

test('short guesses ignore a canton qualifier in the municipality name', () => {
  const results = guessCandidates(
    name('Quarzwerk Wald Nord AG', 'Wald (ZH)', 'Wald'),
  );
  expect(results).toContain(url('quarzwerknord.ch'));
  expect(results).toContain(url('quarzwerkwald.ch'));
});

test('Wikidata comes first and overlapping host/path candidates are retained only once', () => {
  const uid = 'CHE000000001';
  const result = candidatesFor(
    { ...name('Quarzwerk AG'), uid },
    new Map([
      [
        uid,
        [
          'https://official.example/path',
          'http://official.example/path',
          'https://quarzwerk.ch/',
        ],
      ],
      ['CHE000000002', ['https://other.example/']],
    ]),
  );
  expect(result.slice(0, 3)).toEqual([
    { address: 'https://official.example/path', source: 'wikidata' },
    { address: 'https://quarzwerk.ch/', source: 'wikidata' },
    { address: 'https://quarzwerk-ag.ch/', source: 'guess' },
  ]);
  expect(result).toHaveLength(7);
});
