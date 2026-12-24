import { setTimeout } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { NetworkError } from '../index.ts';
import type { Network, NetworkRequest } from '../index.ts';

export interface FakePage {
  status?: number;
  headers?: Record<string, string>;
  body?: string;
  delayMs?: number;
  hang?: boolean;
  error?: NetworkError['kind'];
}
export interface FakeSite {
  addresses?: string[];
  pages?: Record<string, FakePage>;
}

export function fakeWeb(
  sites: Record<string, FakeSite>,
  onRequest?: (request: NetworkRequest) => void,
) {
  const requests: (Pick<NetworkRequest, 'address' | 'headers'> & {
    host: string;
    path: string;
    scheme: string;
    time: number;
  })[] = [];
  const lookups: string[] = [];
  const unknownHosts: string[] = [];
  const fixture = (host: string) => {
    if (!Object.hasOwn(sites, host)) {
      unknownHosts.push(host);
      throw new Error(`Unknown fake host: ${host}`);
    }
    return sites[host];
  };
  const network: Network = {
    async lookup(host, signal) {
      signal.throwIfAborted();
      lookups.push(host);
      return fixture(host).addresses ?? ['93.184.216.34'];
    },
    async get(request) {
      const { url, address, headers, signal } = request;
      signal.throwIfAborted();
      const path = url.pathname + url.search;
      const site = fixture(url.hostname);
      requests.push({
        host: url.hostname,
        path,
        scheme: url.protocol,
        address,
        headers,
        time: performance.now(),
      });
      onRequest?.(request);
      signal.throwIfAborted();
      const page = site.pages?.[path] ??
        site.pages?.[url.pathname] ?? { status: 404 };
      if (page.hang) await setTimeout(60_000, undefined, { signal });
      if (page.delayMs) await setTimeout(page.delayMs, undefined, { signal });
      if (page.error) throw new NetworkError(page.error);
      return {
        status: page.status ?? 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          ...page.headers,
        },
        body: new TextEncoder().encode(page.body ?? ''),
      };
    },
  };
  return { network, requests, lookups, unknownHosts };
}
