import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Lets one request per interval through for each key. A turn lasts until the request is finished, and the interval
 * counts from then, so two requests are never closer together than the interval, however late the first was sent.
 */
export class HostLimiter {
  private readonly tails = new Map<string, Promise<void>>();
  private readonly last = new Map<string, number>();

  /** Resolves when it is this caller's turn; the caller must call the returned function when its request is over. */
  async acquire(
    key: string,
    intervalMs: number,
    signal: AbortSignal,
  ): Promise<() => void> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(
      key,
      previous.then(() => mine),
    );
    try {
      await previous;
      signal.throwIfAborted();
      const wait =
        (this.last.get(key) ?? -Infinity) + intervalMs - performance.now();
      if (wait > 0) await sleep(wait, undefined, { signal });
    } catch (error) {
      release();
      throw error;
    }
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.last.set(key, performance.now());
      release();
    };
  }
}
