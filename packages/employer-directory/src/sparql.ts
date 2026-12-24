import { setTimeout as sleep } from 'node:timers/promises';
import { USER_AGENT } from './web/identity.ts';

export interface SparqlResults {
  head: { vars: string[] };
  results: {
    bindings: Record<
      string,
      {
        type: 'uri' | 'literal' | 'bnode';
        value: string;
        'xml:lang'?: string;
        datatype?: string;
      }
    >[];
  };
}

/** Sends one SPARQL SELECT query and returns the JSON results. Throws on HTTP errors and timeouts. */
export type SparqlTransport = (
  endpoint: string,
  query: string,
  signal?: AbortSignal,
) => Promise<SparqlResults>;

const PAUSES_MS = [2000, 4000];

class TransientError extends Error {}

function abortError(): DOMException {
  return new DOMException('The operation was aborted', 'AbortError');
}

/** POSTs the query with the crawler's User-Agent, 60 s timeout, 3 attempts with pauses of 2 and 4 s. An answer that isn't complete JSON is tried again too. */
export function httpSparqlTransport(
  options: { userAgent?: string; timeoutMs?: number } = {},
): SparqlTransport {
  const userAgent = options.userAgent ?? USER_AGENT;
  const timeoutMs = options.timeoutMs ?? 60_000;

  async function attempt(
    endpoint: string,
    query: string,
    signal: AbortSignal | undefined,
  ): Promise<SparqlResults> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          accept: 'application/sparql-results+json',
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': userAgent,
        },
        body: new URLSearchParams({ query }),
        signal: combined,
      });
      if (!response.ok) {
        await response.body?.cancel();
        const message = `SPARQL endpoint answered HTTP ${response.status}`;
        if (response.status >= 500 || response.status === 429)
          throw new TransientError(message);
        throw new Error(message);
      }
      try {
        return (await response.json()) as SparqlResults;
      } catch (error) {
        // An answer cut off in the middle: invalid JSON or a body that ended early.
        if (signal?.aborted || timeout.aborted) throw error;
        throw new TransientError(
          `SPARQL answer was cut off: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    } catch (error) {
      if (signal?.aborted) throw abortError();
      if (timeout.aborted)
        throw new Error(`SPARQL request timed out after ${timeoutMs} ms`);
      if (error instanceof TransientError) throw error;
      if (error instanceof TypeError)
        throw new TransientError(
          `SPARQL request failed: ${error.cause instanceof Error ? error.cause.message : error.message}`,
        );
      throw error;
    }
  }

  return async (endpoint, query, signal) => {
    for (let tries = 0; ; tries++) {
      try {
        return await attempt(endpoint, query, signal);
      } catch (error) {
        if (!(error instanceof TransientError) || tries >= PAUSES_MS.length)
          throw error;
        try {
          await sleep(PAUSES_MS[tries], undefined, { signal });
        } catch {
          throw abortError();
        }
      }
    }
  };
}
