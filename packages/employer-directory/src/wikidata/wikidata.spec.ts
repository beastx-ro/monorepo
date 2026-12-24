import { expect, test } from 'vitest';
import { createWikidataDirectory, WebsiteDirectoryError } from '../index.ts';
import { bindings, iri, literal } from '../testing/sparql-fixtures.ts';

test('groups official websites by normalised Swiss UID from one SPARQL query', async () => {
  const endpoint = 'https://wikidata.fixture.invalid/query';
  const controller = new AbortController();
  let calls = 0;
  const directory = createWikidataDirectory({
    endpoint,
    async transport(url, query, signal) {
      expect(url).toBe(endpoint);
      expect(signal).toBe(controller.signal);
      expect(query).toMatch(/P4829/);
      expect(query).toMatch(/P856/);
      calls++;
      return bindings(
        {
          uid: literal('CHE-000.000.001'),
          website: iri('https://first.example/'),
        },
        {
          uid: literal('CHE-000.000.001'),
          website: iri('https://second.example/'),
        },
        {
          uid: literal('CHE-000.000.002'),
          website: iri('https://other.example/'),
        },
      );
    },
  });
  expect(await directory.websitesByUid(controller.signal)).toEqual(
    new Map([
      ['CHE000000001', ['https://first.example/', 'https://second.example/']],
      ['CHE000000002', ['https://other.example/']],
    ]),
  );
  expect(calls).toBe(1);
});

test('wraps unreachable Wikidata as a directory error', async () => {
  const directory = createWikidataDirectory({
    async transport() {
      throw new Error('fixture offline');
    },
  });
  await expect(directory.websitesByUid()).rejects.toBeInstanceOf(
    WebsiteDirectoryError,
  );
  await expect(directory.websitesByUid()).rejects.toThrow('fixture offline');
});
