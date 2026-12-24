import { expect, test } from 'vitest';
import { createLindasRegister, RegisterError } from '../index.ts';
import { bindings, iri, literal } from '../testing/sparql-fixtures.ts';

const endpoint = 'https://lindas.fixture.invalid/query';
const row = (id: number, name: string) => ({
  company: iri(`https://register.ld.admin.ch/zefix/company/${id}`),
  legalName: literal(name),
  legalFormCode: literal('0106'),
  legalFormName: literal('Aktiengesellschaft'),
  municipalityId: literal('2939'),
  municipalityName: literal('Schaffhausen'),
});

test('counts, pages and groups bindings by register ID with the canton fallback in both queries', async () => {
  const first = {
    ...row(1, 'Quarzwerk AG'),
    uid: literal('CHE000000001'),
    street: literal('Musterweg 7'),
    postcode: literal('8200'),
    locality: literal('Schaffhausen'),
    purpose: literal('Musterteile'),
  };
  const second = row(2, 'Felsbogen AG');
  const pages = new Map([
    [0, bindings(first, { ...first, purpose: literal('Andere Sprache') })],
    [2, bindings(second, second)],
    [4, bindings(row(3, 'Mondfalz AG'))],
  ]);
  const offsets: number[] = [];
  let countQueries = 0;
  const controller = new AbortController();
  const register = createLindasRegister({
    endpoint,
    pageSize: 2,
    async transport(url, query, signal) {
      expect(url).toBe(endpoint);
      expect(signal).toBe(controller.signal);
      expect(query).toMatch(/containedInPlace/);
      expect(query).toMatch(/addressRegion/);
      expect(query).toMatch(/(?:NOT\s+EXISTS|!\s*BOUND)/i);
      expect(query).toContain('"SH"');
      if (/COUNT\s*\(\s*DISTINCT\s+\?company/i.test(query)) {
        countQueries++;
        return bindings({ count: literal('3') });
      }
      expect(countQueries).toBe(1);
      expect(query).toMatch(/ORDER\s+BY\s+\?company/i);
      expect(query).toMatch(/LIMIT\s+2\b/i);
      const offset = Number(query.match(/OFFSET\s+(\d+)/i)?.[1] ?? 0);
      offsets.push(offset);
      return pages.get(offset) ?? bindings();
    },
  });
  const records = await register.listCompanies('SH', controller.signal);
  expect(offsets).toEqual([0, 2, 4]);
  expect(records).toHaveLength(3);
  expect(records).toEqual(
    expect.arrayContaining([
      {
        registerId: '1',
        canton: 'SH',
        uid: 'CHE000000001',
        legalName: 'Quarzwerk AG',
        legalFormCode: '0106',
        legalFormName: 'Aktiengesellschaft',
        street: 'Musterweg 7',
        postcode: '8200',
        locality: 'Schaffhausen',
        municipalityId: '2939',
        municipalityName: 'Schaffhausen',
        purpose: expect.stringMatching(/^(Musterteile|Andere Sprache)$/),
      },
      expect.objectContaining({
        registerId: '2',
        uid: null,
        postcode: null,
        purpose: null,
        street: null,
        locality: null,
      }),
      expect.objectContaining({ registerId: '3', canton: 'SH' }),
    ]),
  );
});

test('throws an incomplete error when the unique row count disagrees with the register', async () => {
  const register = createLindasRegister({
    async transport(_url, query) {
      return /COUNT/i.test(query)
        ? bindings({ count: literal('2') })
        : bindings(row(1, 'Quarzwerk AG'));
    },
  });
  await expect(register.listCompanies('SH')).rejects.toMatchObject({
    kind: 'incomplete',
    expected: 2,
    received: 1,
  });
});

test('wraps transport errors as register errors', async () => {
  const register = createLindasRegister({
    async transport() {
      throw new Error('fixture offline');
    },
  });
  await expect(register.listCompanies('SH')).rejects.toBeInstanceOf(
    RegisterError,
  );
  await expect(register.listCompanies('SH')).rejects.toMatchObject({
    kind: 'unreachable',
    message: expect.stringContaining('fixture offline'),
  });
});
