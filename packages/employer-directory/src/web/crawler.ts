import { performance } from 'node:perf_hooks';
import { cleanAddress } from './addresses.ts';
import { ipLiteral, isPublicAddress } from './address-policy.ts';
import { CrawlStop, isAbort } from './crawl-stop.ts';
import type { Stop } from './crawl-stop.ts';
import { decodeBody, parseHtml } from './html.ts';
import type { ParsedPage } from './html.ts';
import { USER_AGENT } from './identity.ts';
import { HostLimiter } from './limiter.ts';
import { DEFAULT_LIMITS, NetworkError } from './network.ts';
import type { CrawlLimits, Network, NetworkResponse } from './network.ts';
import { ALLOW_ALL, parseRobots } from './robots.ts';
import type { RobotsRules } from './robots.ts';
import { isExcludedHost } from '../website/excluded-sites.ts';

export interface FetchedPage {
  /** Final address after redirects, cleaned. */
  url: string;
  html: string;
  page: ParsedPage;
}

/** What one company's check may ask of the crawler. */
export interface CrawlSession {
  /** Every page requested so far, robots.txt excluded. */
  readonly visited: string[];
  /**
   * Fetches one page and follows its redirects. `budget` is the number of pages the company may have used when this
   * one starts. Throws CrawlStop when the page can't be used.
   */
  page(address: string, budget: number): Promise<FetchedPage>;
}

/** Shared by all companies of a run: per-host rate limit and robots.txt cache. */
export interface Crawler {
  readonly limits: CrawlLimits;
  session(signal: AbortSignal): CrawlSession;
}

type RobotsEntry =
  { scheme: 'http:' | 'https:'; rules: RobotsRules } | { stop: Stop };

interface Hop {
  url: URL;
  intervalMs: number;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

function abortError(): DOMException {
  return new DOMException('The operation was aborted', 'AbortError');
}

function siteKey(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

export function createCrawler(options: {
  network: Network;
  limits?: CrawlLimits;
  userAgent?: string;
}): Crawler {
  const { network } = options;
  const limits = options.limits ?? DEFAULT_LIMITS;
  const userAgent = options.userAgent ?? USER_AGENT;
  const limiter = new HostLimiter();
  const robots = new Map<string, Promise<RobotsEntry>>();
  const addresses = new Map<string, string[]>();

  function translate(
    error: unknown,
    signal: AbortSignal,
    timeout: AbortSignal,
  ): Error {
    if (error instanceof CrawlStop) return error;
    if (signal.aborted) return isAbort(error) ? (error as Error) : abortError();
    if (timeout.aborted)
      return new CrawlStop({ type: 'failed', reason: 'timeout' });
    if (error instanceof NetworkError) {
      if (error.kind === 'refused' || error.kind === 'tls')
        return new CrawlStop({ type: 'dropped', reason: 'unreachable' });
      if (error.kind === 'too-large')
        return new CrawlStop({ type: 'failed', reason: 'too-large' });
      return new CrawlStop({ type: 'failed', reason: 'connection-error' });
    }
    if (isAbort(error)) return error as Error;
    return new CrawlStop({ type: 'failed', reason: 'connection-error' });
  }

  /** One page's requests: its redirect chain shares one timeout, and waiting for turns doesn't count. */
  async function fetchChain(
    start: URL,
    signal: AbortSignal,
    beforeHop?: (url: URL) => Promise<Hop>,
    onFirstRequest?: () => void,
  ): Promise<{ url: URL; response: NetworkResponse }> {
    let remaining = limits.pageTimeoutMs;
    async function timed<T>(operation: (hop: AbortSignal) => Promise<T>) {
      signal.throwIfAborted();
      if (remaining <= 0)
        throw new CrawlStop({ type: 'failed', reason: 'timeout' });
      const timeout = AbortSignal.timeout(Math.ceil(remaining));
      const began = performance.now();
      try {
        return await operation(AbortSignal.any([signal, timeout]));
      } catch (error) {
        throw translate(error, signal, timeout);
      } finally {
        remaining -= performance.now() - began;
      }
    }

    let url = start;
    let intervalMs = limits.minIntervalMs;
    for (let redirects = 0; ; redirects++) {
      if (beforeHop) ({ url, intervalMs } = await beforeHop(url));

      const literal = ipLiteral(url.hostname);
      let resolved = literal ? [literal] : addresses.get(url.hostname);
      if (!resolved) {
        resolved = await timed((hop) => network.lookup(url.hostname, hop));
        addresses.set(url.hostname, resolved);
      }
      if (!resolved.length)
        throw new CrawlStop({ type: 'dropped', reason: 'no-dns' });
      if (!resolved.every(isPublicAddress))
        throw new CrawlStop({ type: 'dropped', reason: 'private-address' });

      const finished = await limiter.acquire(
        siteKey(url.hostname),
        intervalMs,
        signal,
      );
      if (redirects === 0) onFirstRequest?.();
      const target = url;
      let response: NetworkResponse;
      try {
        response = await timed((hop) =>
          network.get({
            url: target,
            address: resolved[0],
            headers: {
              'user-agent': userAgent,
              accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
              'accept-language': 'de-CH,de;q=0.9,fr;q=0.8,it;q=0.7,en;q=0.6',
            },
            signal: hop,
            maxBytes: limits.maxBodyBytes,
          }),
        );
      } finally {
        finished();
      }

      const location = response.headers['location'];
      if (!REDIRECTS.has(response.status) || !location)
        return { url, response };
      if (redirects >= limits.maxRedirects)
        throw new CrawlStop({ type: 'dropped', reason: 'unreachable' });
      try {
        const next = new URL(cleanAddress(new URL(location, url).href));
        if (next.protocol !== 'http:' && next.protocol !== 'https:')
          throw new Error('not a web address');
        url = next;
      } catch {
        throw new CrawlStop({ type: 'dropped', reason: 'unreachable' });
      }
    }
  }

  async function fetchRobots(
    url: URL,
    protocol: 'http:' | 'https:',
    signal: AbortSignal,
  ): Promise<RobotsEntry> {
    const address = new URL(
      '/robots.txt',
      protocol === url.protocol ? url.origin : `${protocol}//${url.hostname}`,
    );
    const { response } = await fetchChain(address, signal);
    if (response.status >= 200 && response.status < 300) {
      const body = decodeBody(response.body, response.headers['content-type']);
      return { scheme: protocol, rules: parseRobots(address.href, body) };
    }
    if (response.status === 429 || response.status >= 500)
      throw new CrawlStop({ type: 'failed', reason: 'robots-unavailable' });
    return { scheme: protocol, rules: ALLOW_ALL };
  }

  async function loadRobots(
    url: URL,
    signal: AbortSignal,
  ): Promise<RobotsEntry> {
    const protocol = url.protocol === 'http:' ? 'http:' : 'https:';
    try {
      try {
        return await fetchRobots(url, protocol, signal);
      } catch (error) {
        const unreachable =
          error instanceof CrawlStop &&
          error.stop.type === 'dropped' &&
          error.stop.reason === 'unreachable';
        if (!unreachable || protocol === 'http:') throw error;
        return await fetchRobots(url, 'http:', signal);
      }
    } catch (error) {
      if (error instanceof CrawlStop) {
        const { stop } = error;
        return {
          stop:
            stop.type === 'failed'
              ? { type: 'failed', reason: 'robots-unavailable' }
              : stop,
        };
      }
      throw error;
    }
  }

  async function robotsFor(
    url: URL,
    signal: AbortSignal,
  ): Promise<RobotsEntry> {
    const key = `${url.protocol}//${url.host}`;
    for (;;) {
      signal.throwIfAborted();
      let entry = robots.get(key);
      if (!entry) {
        const created = loadRobots(url, signal);
        entry = created;
        robots.set(key, created);
        created.catch(() => {
          if (robots.get(key) === created) robots.delete(key);
        });
      }
      try {
        return await entry;
      } catch (error) {
        if (!isAbort(error) || signal.aborted) throw error;
      }
    }
  }

  function statusStop(status: number): Stop | null {
    if (status >= 200 && status < 300) return null;
    if (status === 401 || status === 403 || status === 451)
      return { type: 'not-allowed', reason: `http-${status}` };
    if (status === 429) return { type: 'failed', reason: 'rate-limited' };
    if (status >= 500) return { type: 'failed', reason: 'server-error' };
    return { type: 'dropped', reason: `http-${status}` };
  }

  return {
    limits,
    session(signal) {
      const visited: string[] = [];

      async function beforeHop(url: URL): Promise<Hop> {
        if (isExcludedHost(url.hostname))
          throw new CrawlStop({ type: 'dropped', reason: 'excluded-site' });
        const entry = await robotsFor(url, signal);
        if ('stop' in entry) throw new CrawlStop(entry.stop);
        const next = new URL(url);
        if (entry.scheme !== next.protocol) {
          next.protocol = entry.scheme;
          next.port = '';
        }
        if (entry.rules.crawlDelayMs > limits.maxCrawlDelayMs)
          throw new CrawlStop({ type: 'not-allowed', reason: 'crawl-delay' });
        if (!entry.rules.allows(next.href))
          throw new CrawlStop({ type: 'not-allowed', reason: 'robots' });
        return {
          url: next,
          intervalMs: Math.max(limits.minIntervalMs, entry.rules.crawlDelayMs),
        };
      }

      return {
        visited,
        async page(address, budget) {
          if (visited.length >= Math.min(budget, limits.maxPagesPerCompany))
            throw new CrawlStop({ type: 'dropped', reason: 'page-limit' });
          let start: URL;
          try {
            start = new URL(cleanAddress(address));
          } catch {
            throw new CrawlStop({ type: 'dropped', reason: 'unreachable' });
          }
          if (start.protocol !== 'http:' && start.protocol !== 'https:')
            throw new CrawlStop({ type: 'dropped', reason: 'unreachable' });
          const { url, response } = await fetchChain(
            start,
            signal,
            beforeHop,
            () => visited.push(start.href),
          );
          const stop = statusStop(response.status);
          if (stop) throw new CrawlStop(stop);
          const finalAddress = cleanAddress(url.href);
          const html = decodeBody(
            response.body,
            response.headers['content-type'],
          );
          return {
            url: finalAddress,
            html,
            page: parseHtml(html, finalAddress),
          };
        },
      };
    },
  };
}
