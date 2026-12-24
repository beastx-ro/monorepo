import { expect, test } from 'vitest';
import { createLindasRegister, RegisterError } from '../index.ts';
import { bindings, iri, literal } from '../testing/sparql-fixtures.ts';

const base = (id: number) => ({
  company: iri(`https://register.ld.admin.ch/zefix/company/${id}`),
  legalName: literal(`Firma ${id} AG`),
  legalFormCode: literal('0106'),
  legalFormName: literal('Aktiengesellschaft'),
});

function register(
  row: Record<string, ReturnType<typeof literal> | ReturnType<typeof iri>>,
) {
  return createLindasRegister({
    endpoint: 'https://lindas.fixture.invalid/query',
    async transport(_url, query) {
      return /COUNT\s*\(/i.test(query)
        ? bindings({ count: literal('1') })
        : bindings(row);
    },
  });
}

test('a municipality without an entry falls back to its address and the locality', async () => {
  const [company] = await register({
    ...base(1),
    locality: literal('Moutier'),
    municipality: iri('https://ld.admin.ch/municipality/700'),
  }).listCompanies('BE');
  expect(company).toMatchObject({
    municipalityId: '700',
    municipalityName: 'Moutier',
  });
});

test('the number is the name when there is no locality either', async () => {
  const [company] = await register({
    ...base(1),
    municipality: iri('https://ld.admin.ch/municipality/700'),
  }).listCompanies('BE');
  expect(company).toMatchObject({
    municipalityId: '700',
    municipalityName: '700',
  });
});

test('a municipality with its own entry keeps its id and name', async () => {
  const [company] = await register({
    ...base(1),
    locality: literal('Other'),
    municipality: iri('https://ld.admin.ch/municipality/2939'),
    municipalityId: literal('2939'),
    municipalityName: literal('Schaffhausen'),
  }).listCompanies('SH');
  expect(company).toMatchObject({
    municipalityId: '2939',
    municipalityName: 'Schaffhausen',
  });
});

test('a missing legal form still stops the import', async () => {
  const { legalFormName: _omitted, ...row } = base(1);
  await expect(
    register({
      ...row,
      municipality: iri('https://ld.admin.ch/municipality/700'),
    }).listCompanies('BE'),
  ).rejects.toBeInstanceOf(RegisterError);
});
