export interface Network {
  /** All IPv4 and IPv6 addresses of a host name; [] when it has none (NXDOMAIN, no records). */
  lookup(hostname: string, signal: AbortSignal): Promise<string[]>;
  /** One GET to `address`, with `url`'s host as Host and TLS server name. Never follows redirects. */
  get(request: NetworkRequest): Promise<NetworkResponse>;
}

export interface NetworkRequest {
  url: URL;
  address: string; // already checked with isPublicAddress
  headers: Readonly<Record<string, string>>; // includes user-agent
  signal: AbortSignal; // the crawler aborts it when the page's limits.pageTimeoutMs is used up
  maxBytes: number;
}

export interface NetworkResponse {
  status: number;
  headers: Readonly<Record<string, string>>; // lower-case names
  body: Uint8Array; // decompressed
}

export class NetworkError extends Error {
  readonly kind: 'refused' | 'tls' | 'reset' | 'too-large';
  constructor(kind: NetworkError['kind'], message?: string) {
    super(message ?? kind);
    this.name = 'NetworkError';
    this.kind = kind;
  }
}

export interface CrawlLimits {
  minIntervalMs: number; // per host
  pageTimeoutMs: number; // request time of a page's whole redirect chain, waits not counted
  maxPagesPerCompany: number;
  websitePageBudget: number; // pages the website search may use
  maxRedirects: number;
  maxBodyBytes: number;
  maxCrawlDelayMs: number;
}

export const DEFAULT_LIMITS: CrawlLimits = {
  minIntervalMs: 1000,
  pageTimeoutMs: 10_000,
  maxPagesPerCompany: 10,
  websitePageBudget: 8,
  maxRedirects: 5,
  maxBodyBytes: 2_000_000,
  maxCrawlDelayMs: 10_000,
};
