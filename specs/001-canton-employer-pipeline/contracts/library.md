# Contract: `@beastx/employer-directory` exports

Everything below is exported from `packages/employer-directory/src/index.ts`. The acceptance tests are written against
these names and signatures, and against [cli.md](./cli.md). Anything not listed is internal and may change.

All functions that take a `signal` stop with an `AbortError` (`DOMException` named `AbortError`) when it is aborted.

## Entry point

```ts
/** Runs one command line. Resolves to the exit code in cli.md; never calls process.exit. */
export function main(
  argv: readonly string[],
  deps?: Partial<Dependencies>,
): Promise<number>;

export interface Dependencies {
  /** Postgres database name. Default: EMPLOYER_DIRECTORY_DATABASE, else 'employer_directory'. */
  database: string;
  register: RegisterSource;
  websiteDirectory: WebsiteDirectory;
  network: Network;
  limits: CrawlLimits;
  /** Minimum time between progress lines. Default 5000. Tests pass 0 to get a line after every company. */
  progressIntervalMs: number;
  now: () => Date;
  /** Aborting it interrupts a run (exit code 130). Default: aborted on SIGINT or SIGTERM. */
  signal: AbortSignal;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

/** The real register, Wikidata, network, limits, clock, signals and process streams. Used by src/bin.ts. */
export function productionDependencies(env?: NodeJS.ProcessEnv): Dependencies;
```

`src/bin.ts` is `process.exitCode = await main(process.argv.slice(2), productionDependencies())`.

## Cantons

```ts
export type CantonCode =
  | 'AG'
  | 'AI'
  | 'AR'
  | 'BE'
  | 'BL'
  | 'BS'
  | 'FR'
  | 'GE'
  | 'GL'
  | 'GR'
  | 'JU'
  | 'LU'
  | 'NE'
  | 'NW'
  | 'OW'
  | 'SG'
  | 'SH'
  | 'SO'
  | 'SZ'
  | 'TG'
  | 'TI'
  | 'UR'
  | 'VD'
  | 'VS'
  | 'ZG'
  | 'ZH';
export const CANTONS: readonly { code: CantonCode; name: string }[]; // ordered by code
/** Case-insensitive; null for anything else. */
export function parseCanton(input: string): CantonCode | null;
```

## Register

```ts
export interface RegisterCompany {
  registerId: string; // EHRAID
  uid: string | null; // 'CHE242294601'
  legalName: string;
  legalFormCode: string; // eCH-0097, '0107'
  legalFormName: string;
  street: string | null;
  postcode: string | null;
  locality: string | null;
  municipalityId: string; // BFS number
  municipalityName: string;
  canton: CantonCode;
  purpose: string | null;
}

export interface RegisterSource {
  /** Every company whose seat is in the canton. Throws RegisterError rather than returning a partial list. */
  listCompanies(
    canton: CantonCode,
    signal?: AbortSignal,
  ): Promise<RegisterCompany[]>;
}

export class RegisterError extends Error {
  readonly kind: 'unreachable' | 'incomplete';
  readonly expected?: number; // for 'incomplete'
  readonly received?: number;
  constructor(
    kind: 'unreachable' | 'incomplete',
    message: string,
    counts?: { expected: number; received: number },
  );
}

/** Legal name contains "in Liquidation", "en liquidation" or "in liquidazione", case-insensitive. */
export function isInLiquidation(legalName: string): boolean;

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

/** POSTs the query with the crawler's User-Agent, 60 s timeout, 3 attempts with pauses of 2 and 4 s. An answer that isn't complete JSON is tried again too. */
export function httpSparqlTransport(options?: {
  userAgent?: string;
  timeoutMs?: number;
}): SparqlTransport;

/** Reads LINDAS: a count query, then pages of `pageSize` (default 2000) rows; see research.md. */
export function createLindasRegister(options?: {
  endpoint?: string; // default 'https://lindas.admin.ch/query'
  transport?: SparqlTransport;
  pageSize?: number;
}): RegisterSource;
```

## Wikidata

```ts
export interface WebsiteDirectory {
  /** Official websites keyed by UID without separators ('CHE105909036'). Throws WebsiteDirectoryError. */
  websitesByUid(
    signal?: AbortSignal,
  ): Promise<ReadonlyMap<string, readonly string[]>>;
}
export class WebsiteDirectoryError extends Error {
  constructor(message: string);
}
export function createWikidataDirectory(options?: {
  endpoint?: string; // default 'https://query.wikidata.org/sparql'
  transport?: SparqlTransport;
}): WebsiteDirectory;
```

## Network

The only way the pipeline reaches websites. Tests substitute it; the production one is `createNodeNetwork()`.

```ts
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
  constructor(
    kind: 'refused' | 'tls' | 'reset' | 'too-large',
    message?: string,
  );
}

export function createNodeNetwork(): Network;
/** True only for public unicast addresses (see research.md, "Private networks"). */
export function isPublicAddress(address: string): boolean;

export interface CrawlLimits {
  minIntervalMs: number; // per host
  pageTimeoutMs: number; // request time of a page's whole redirect chain, waits not counted
  maxPagesPerCompany: number;
  websitePageBudget: number; // pages the website search may use
  maxRedirects: number;
  maxBodyBytes: number;
  maxCrawlDelayMs: number;
}
/** { minIntervalMs: 1000, pageTimeoutMs: 10000, maxPagesPerCompany: 10, websitePageBudget: 8, maxRedirects: 5, maxBodyBytes: 2_000_000, maxCrawlDelayMs: 10000 } */
export const DEFAULT_LIMITS: CrawlLimits;
export const ROBOTS_TOKEN: 'beastx-employer-directory';
/** 'beastx-employer-directory/<version> (+https://github.com/beastx-ro/monorepo)' */
export const USER_AGENT: string;
```

## Checking one company

```ts
export type CandidateSource = 'wikidata' | 'guess';
export interface Candidate {
  address: string;
  source: CandidateSource;
}

/** What the guesses are made from. The places are removed from the name for the short guesses. */
export interface CompanyName {
  legalName: string;
  municipalityName: string;
  locality: string | null;
}
/** At most 30 home page addresses guessed from the legal name, in the order of research.md. */
export function guessCandidates(company: CompanyName): string[];
/** Wikidata's websites for the UID first, then guesses; duplicates (same host and path) removed. */
export function candidatesFor(
  company: CompanyName & { uid: string | null },
  websites: ReadonlyMap<string, readonly string[]>,
): Candidate[];

export interface CompanyToCheck {
  registerId: string;
  uid: string | null;
  legalName: string;
  street: string | null;
  postcode: string | null;
}

export type WebsiteOutcome =
  | 'verified'
  | 'group'
  | 'unverified'
  | 'not-found'
  | 'not-allowed'
  | 'needs-browser'
  | 'failed';
export type EvidenceRule =
  | 'uid'
  | 'name-and-postcode'
  | 'name-and-postcode-other-uid'
  | 'name-and-street'
  | 'name-and-street-other-uid';
export type FailureReason =
  | 'timeout'
  | 'connection-error'
  | 'server-error'
  | 'rate-limited'
  | 'too-large'
  | 'robots-unavailable';
export type CareerOutcome =
  'found' | 'not-found' | 'not-allowed' | 'needs-browser' | 'failed';
export type Platform =
  | 'refline'
  | 'umantis'
  | 'successfactors'
  | 'workday'
  | 'softgarden'
  | 'teamtailor'
  | 'personio'
  | 'smartrecruiters'
  | 'greenhouse'
  | 'lever';
export const PLATFORM_NAMES: Readonly<Record<Platform, string>>; // 'SuccessFactors', 'softgarden', ...

export type WebsiteCheck =
  | {
      outcome: 'verified' | 'group';
      address: string;
      source: CandidateSource;
      evidencePage: string;
      evidenceRule: EvidenceRule;
    }
  | {
      outcome: 'unverified' | 'not-allowed' | 'needs-browser';
      address: string;
      source: CandidateSource;
      reason: string;
    }
  | { outcome: 'not-found'; address: null; source: null; reason: string }
  | { outcome: 'failed'; reason: FailureReason };

export type CareerCheck =
  | {
      outcome: 'found' | 'not-allowed';
      address: string;
      platform: Platform | 'not-recognised';
    }
  | { outcome: 'needs-browser'; address: string; reason: string }
  | { outcome: 'not-found'; reason: string }
  | { outcome: 'failed'; reason: FailureReason };

export interface CompanyCheck {
  website: WebsiteCheck;
  /** null unless the website is verified or group */
  career: CareerCheck | null;
  /** every page requested for this company, robots.txt excluded; length <= limits.maxPagesPerCompany */
  pagesVisited: string[];
}

/** Shared by all companies of a run: per-host rate limit and robots.txt cache. */
export interface Crawler {}
export function createCrawler(options: {
  network: Network;
  limits?: CrawlLimits;
  userAgent?: string;
}): Crawler;

/**
 * Verifies candidates in order (FR-005), then looks for the career page (FR-007, FR-008). `onWebsite` is called and
 * awaited once the website check has ended, before the career search starts, so that the result can be stored.
 */
export function checkCompany(
  company: CompanyToCheck,
  candidates: readonly Candidate[],
  crawler: Crawler,
  signal: AbortSignal,
  onWebsite?: (website: WebsiteCheck) => Promise<void>,
): Promise<CompanyCheck>;

/**
 * Looks for the career page only, on a website that an earlier run already verified (`verified` or `group`).
 * Used when a company has `career_due` but not `website_due`. Reads the website's home, legal notice and contact pages
 * again to find career links, because page contents aren't stored, but doesn't verify the website again.
 */
export function checkCareerPage(
  website: string,
  crawler: Crawler,
  signal: AbortSignal,
): Promise<{ career: CareerCheck; pagesVisited: string[] }>;

/** Recognises the platform from a career page's final address and HTML. */
export function detectPlatform(page: {
  address: string;
  html: string;
}): Platform | null;
```

## Reading results

```ts
export interface Store {
  close(): Promise<void>;
}
/** Creates the database if needed and applies migrations. */
export function openStore(database: string): Promise<Store>;

/** One company with its results. `website` is set only for `verified` and `group`, `websiteCheckedAddress` for any outcome with an address. */
export interface CompanyRecord {
  registerId: string;
  uid: string | null; // 'CHE242294601'
  legalName: string;
  legalFormCode: string;
  legalForm: string;
  street: string | null;
  postcode: string | null;
  locality: string | null;
  municipality: string;
  municipalityId: string;
  canton: CantonCode;
  purpose: string | null;
  inLiquidation: boolean;
  website: string | null;
  websiteOutcome: WebsiteOutcome | null;
  websiteCheckedAddress: string | null;
  websiteSource: CandidateSource | null;
  websiteEvidencePage: string | null;
  websiteEvidenceRule: EvidenceRule | null;
  websiteReason: string | null;
  websiteCheckedAt: Date | null;
  websiteFailedAt: Date | null;
  websiteFailedReason: FailureReason | null;
  careerPage: string | null;
  careerOutcome: CareerOutcome | null;
  careerPlatform: Platform | 'not-recognised' | null;
  careerReason: string | null;
  careerCheckedAt: Date | null;
  careerFailedAt: Date | null;
  careerFailedReason: FailureReason | null;
}

/** Registered companies of the canton, ordered by legal name and register ID. For tests and checks. */
export function readCompanies(
  store: Store,
  canton: CantonCode,
): Promise<CompanyRecord[]>;
/** Every company of the canton, including those no longer registered, with `registered`. For tests and checks. */
export function readAllCompanies(
  store: Store,
  canton: CantonCode,
): Promise<(CompanyRecord & { registered: boolean })[]>;

export interface Summary {
  canton: CantonCode;
  source: string;
  registerReadAt: Date;
  companies: number;
  inLiquidation: number;
  inShares: number;
  website: Record<
    | 'verified'
    | 'group'
    | 'unverified'
    | 'not-found'
    | 'not-allowed'
    | 'needs-browser',
    number
  >;
  careerPages: number;
  platforms: Record<Platform | 'not-recognised', number>;
  notYetChecked: number;
  failedWebsiteChecks: Partial<Record<FailureReason, number>>;
  failedCareerChecks: Partial<Record<FailureReason, number>>;
}
/** null when the canton was never imported. */
export function readSummary(
  store: Store,
  canton: CantonCode,
): Promise<Summary | null>;
/** The text printed by `summary`, exactly as in cli.md. */
export function formatSummary(summary: Summary): string;

export interface RunRecord {
  id: number;
  canton: CantonCode;
  fullRecheck: boolean;
  status: 'running' | 'completed' | 'interrupted' | 'failed';
  startedAt: Date;
  endedAt: Date | null;
  companiesToCheck: number;
  companiesDone: number;
  companiesFailed: number;
  reason: string | null;
}
/** Newest first. */
export function readRuns(
  store: Store,
  canton: CantonCode,
): Promise<RunRecord[]>;
```
