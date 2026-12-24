import { expect, test } from 'vitest';
import { createLindasRegister, RegisterError } from '../index.ts';
import { bindings, iri, literal } from '../testing/sparql-fixtures.ts';

const company = (id: number) => ({
  company: iri(`https://register.ld.admin.ch/zefix/company/${id}`),
  legalName: literal(`Firma ${id} AG`),
  municipalityId: literal('2939'),
  municipalityName: literal('Schaffhausen'),
});
const german = {
  legalFormCode: literal('0107'),
  legalFormName: { type: 'literal', value: 'GmbH', 'xml:lang': 'de' } as const,
};
const french = {
  legalFormCode: literal('0107'),
  legalFormName: { type: 'literal', value: 'Sàrl', 'xml:lang': 'fr' } as const,
};

function register(
  pages: ReturnType<typeof bindings>[],
  queries: string[] = [],
) {
  return createLindasRegister({
    endpoint: 'https://lindas.fixture.invalid/query',
    pageSize: 2,
    async transport(_url, query) {
      queries.push(query);
      if (/COUNT/i.test(query)) return bindings({ count: literal('2') });
      const offset = Number(query.match(/OFFSET\s+(\d+)/i)?.[1] ?? 0);
      return pages[offset / 2] ?? bindings();
    },
  });
}

test('looks the legal form up outside the zefix graph', async () => {
  const queries: string[] = [];
  await register(
    [bindings({ ...company(1), ...german }, { ...company(2), ...german })],
    queries,
  ).listCompanies('SH');
  const page = queries.find((query) => /OFFSET/i.test(query)) ?? '';
  const graphBlock =
    /GRAPH\s*<[^>]+>\s*\{([\s\S]*?)\n {2}\}/.exec(page)?.[1] ?? '';
  expect(graphBlock).toContain('schema:additionalType');
  expect(graphBlock).not.toMatch(/legalFormName/);
  expect(page).toMatch(/legalFormName/);
});

test('takes the German legal form name when its rows are on different pages', async () => {
  const records = await register([
    bindings({ ...company(1), ...french }, { ...company(2), ...french }),
    bindings({ ...company(1), ...german }, { ...company(2), ...german }),
  ]).listCompanies('SH');
  expect(records.map((record) => record.legalFormName)).toEqual([
    'GmbH',
    'GmbH',
  ]);
  expect(records.map((record) => record.legalFormCode)).toEqual([
    '0107',
    '0107',
  ]);
});

test('refuses a company without a legal form instead of storing an empty one', async () => {
  const error = await register([bindings(company(1), company(2))])
    .listCompanies('SH')
    .catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(RegisterError);
  expect((error as RegisterError).kind).toBe('incomplete');
});
