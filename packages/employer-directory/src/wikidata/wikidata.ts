import { httpSparqlTransport } from '../sparql.ts';
import type { SparqlTransport } from '../sparql.ts';

export interface WebsiteDirectory {
  /** Official websites keyed by UID without separators ('CHE105909036'). Throws WebsiteDirectoryError. */
  websitesByUid(
    signal?: AbortSignal,
  ): Promise<ReadonlyMap<string, readonly string[]>>;
}

export class WebsiteDirectoryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebsiteDirectoryError';
  }
}

const QUERY = `SELECT ?uid ?website WHERE {
  ?item wdt:P4829 ?uid ;
        wdt:P856 ?website .
}`;

export function createWikidataDirectory(
  options: { endpoint?: string; transport?: SparqlTransport } = {},
): WebsiteDirectory {
  const endpoint = options.endpoint ?? 'https://query.wikidata.org/sparql';
  const transport = options.transport ?? httpSparqlTransport();
  return {
    async websitesByUid(signal) {
      let results;
      try {
        results = await transport(endpoint, QUERY, signal);
      } catch (error) {
        if ((error as { name?: string } | null)?.name === 'AbortError')
          throw error;
        throw new WebsiteDirectoryError(
          error instanceof Error ? error.message : String(error),
        );
      }
      const websites = new Map<string, string[]>();
      for (const row of results.results.bindings) {
        const uid = row['uid']?.value
          .replace(/[^A-Za-z0-9]/g, '')
          .toUpperCase();
        const website = row['website']?.value;
        if (!uid || !website) continue;
        const list = websites.get(uid) ?? [];
        if (!list.includes(website)) list.push(website);
        websites.set(uid, list);
      }
      return websites;
    },
  };
}
