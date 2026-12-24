import type { SparqlResults } from '../index.ts';

export function bindings(
  ...rows: SparqlResults['results']['bindings']
): SparqlResults {
  return {
    head: { vars: [...new Set(rows.flatMap(Object.keys))] },
    results: { bindings: rows },
  };
}

export const literal = (value: string) => ({ type: 'literal', value }) as const;
export const iri = (value: string) => ({ type: 'uri', value }) as const;
