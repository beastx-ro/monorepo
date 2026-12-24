export type FailureReason =
  | 'timeout'
  | 'connection-error'
  | 'server-error'
  | 'rate-limited'
  | 'too-large'
  | 'robots-unavailable';

/** Why a page could not be used: a temporary failure, a candidate that is simply not there, or a refusal. */
export type Stop =
  | { type: 'failed'; reason: FailureReason }
  | { type: 'dropped'; reason: string }
  | { type: 'not-allowed'; reason: string };

export class CrawlStop extends Error {
  readonly stop: Stop;
  constructor(stop: Stop) {
    super(`${stop.type}: ${stop.reason}`);
    this.name = 'CrawlStop';
    this.stop = stop;
  }
}

export function isAbort(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'AbortError';
}
