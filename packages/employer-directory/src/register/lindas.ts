import type { CantonCode } from '../cantons.ts';
import { httpSparqlTransport } from '../sparql.ts';
import type { SparqlResults, SparqlTransport } from '../sparql.ts';
import { RegisterError } from './register.ts';
import type { RegisterCompany, RegisterSource } from './register.ts';

const DEFAULT_ENDPOINT = 'https://lindas.admin.ch/query';
const GRAPH = 'https://lindas.admin.ch/foj/zefix';

type Binding = SparqlResults['results']['bindings'][number][string];

/** Companies whose municipality is in the canton, or in no canton but whose address names it. */
function membership(canton: CantonCode): string {
  return `
    { ?company <https://schema.ld.admin.ch/municipality> ?municipality .
      ?municipality schema:containedInPlace ?cantonIri .
      ?cantonIri a <https://schema.ld.admin.ch/Canton> ;
                 schema:alternateName "${canton}" . }
    UNION
    { ?company <https://schema.ld.admin.ch/municipality> ?municipality .
      FILTER NOT EXISTS {
        ?municipality schema:containedInPlace ?anyCanton .
        ?anyCanton a <https://schema.ld.admin.ch/Canton> .
      }
      ?company schema:address ?memberAddress .
      ?memberAddress schema:addressRegion "${canton}" . }`;
}

function countQuery(canton: CantonCode): string {
  return `PREFIX schema: <http://schema.org/>
SELECT (COUNT(DISTINCT ?company) AS ?count)
WHERE {
  GRAPH <${GRAPH}> { ?company schema:legalName ?legalName . }
  ${membership(canton)}
}`;
}

function pageQuery(canton: CantonCode, limit: number, offset: number): string {
  return `PREFIX schema: <http://schema.org/>
SELECT ?company ?uid ?legalName ?legalFormCode ?legalFormName ?street ?postcode ?locality
       ?municipalityId ?municipalityName ?municipality ?purpose
WHERE {
  GRAPH <${GRAPH}> {
    ?company schema:legalName ?legalName .
    OPTIONAL { ?company schema:identifier ?uidNode .
               ?uidNode schema:name "CompanyUID" ; schema:value ?uid . }
    OPTIONAL { ?company schema:additionalType ?legalForm . }
    OPTIONAL { ?company schema:address ?address .
               OPTIONAL { ?address schema:streetAddress ?street . }
               OPTIONAL { ?address schema:postalCode ?postcode . }
               OPTIONAL { ?address schema:addressLocality ?locality . } }
    OPTIONAL { ?company schema:description ?purpose . }
  }
  ${membership(canton)}
  OPTIONAL { ?legalForm schema:name ?legalFormName ; schema:identifier ?legalFormCode . }
  OPTIONAL { ?municipality schema:identifier ?municipalityId . }
  OPTIONAL { ?municipality schema:name ?municipalityName . }
}
ORDER BY ?company
LIMIT ${limit} OFFSET ${offset}`;
}

/** Prefers untagged and German values when a company has several. */
function better(next: Binding, current: Binding | undefined): boolean {
  if (!current) return true;
  const rank = (binding: Binding) => {
    const language = binding['xml:lang'];
    return !language ? 0 : language === 'de' ? 1 : 2;
  };
  return rank(next) < rank(current);
}

const FIELDS = [
  'uid',
  'legalName',
  'legalFormCode',
  'legalFormName',
  'street',
  'postcode',
  'locality',
  'municipalityId',
  'municipalityName',
  'municipality',
  'purpose',
] as const;

type Field = (typeof FIELDS)[number];

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isAbort(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'AbortError';
}

/** Reads LINDAS: a count query, then pages of `pageSize` (default 2000) rows; see research.md. */
export function createLindasRegister(
  options: {
    endpoint?: string;
    transport?: SparqlTransport;
    pageSize?: number;
  } = {},
): RegisterSource {
  const endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
  const transport = options.transport ?? httpSparqlTransport();
  const pageSize = options.pageSize ?? 2000;

  async function query(text: string, signal?: AbortSignal) {
    try {
      return await transport(endpoint, text, signal);
    } catch (error) {
      if (isAbort(error) || signal?.aborted) throw error;
      throw new RegisterError('unreachable', describe(error));
    }
  }

  return {
    async listCompanies(canton, signal) {
      const counted = await query(countQuery(canton), signal);
      const expected = Number(counted.results.bindings[0]?.['count']?.value);
      if (!Number.isInteger(expected))
        throw new RegisterError(
          'unreachable',
          'the register did not answer the count query',
        );

      const companies = new Map<string, Partial<Record<Field, Binding>>>();
      for (let offset = 0; ; offset += pageSize) {
        const page = await query(pageQuery(canton, pageSize, offset), signal);
        for (const row of page.results.bindings) {
          const iri = row['company']?.value;
          if (!iri) continue;
          const registerId = iri.slice(iri.lastIndexOf('/') + 1);
          const fields = companies.get(registerId) ?? {};
          for (const field of FIELDS) {
            const value = row[field];
            if (value && better(value, fields[field])) fields[field] = value;
          }
          companies.set(registerId, fields);
        }
        if (page.results.bindings.length < pageSize) break;
      }
      if (companies.size !== expected)
        throw new RegisterError(
          'incomplete',
          `the register listed ${companies.size} of ${expected} companies`,
          { expected, received: companies.size },
        );

      return [...companies].map(([registerId, fields]): RegisterCompany => {
        const text = (field: Field) => fields[field]?.value ?? null;
        const required = (field: Field) => {
          const value = text(field);
          if (!value)
            throw new RegisterError(
              'incomplete',
              `the register has no ${field} for company ${registerId}`,
            );
          return value;
        };
        // A municipality without an entry of its own (such as 700) must not stop an import.
        const municipalityIri = text('municipality');
        const municipalityId =
          text('municipalityId') ??
          (municipalityIri
            ? municipalityIri.slice(municipalityIri.lastIndexOf('/') + 1) ||
              null
            : null);
        if (!municipalityId)
          throw new RegisterError(
            'incomplete',
            `the register has no municipality for company ${registerId}`,
          );
        const uid = text('uid')
          ?.replace(/[^A-Za-z0-9]/g, '')
          .toUpperCase();
        return {
          registerId,
          uid: uid || null,
          legalName: required('legalName'),
          legalFormCode: required('legalFormCode'),
          legalFormName: required('legalFormName'),
          street: text('street'),
          postcode: text('postcode'),
          locality: text('locality'),
          municipalityId,
          municipalityName:
            text('municipalityName') ?? text('locality') ?? municipalityId,
          canton,
          purpose: text('purpose'),
        };
      });
    },
  };
}
