export { main } from './cli/main.ts';
export { productionDependencies } from './cli/dependencies.ts';
export type { Dependencies } from './cli/dependencies.ts';

export { CANTONS, parseCanton } from './cantons.ts';
export type { CantonCode } from './cantons.ts';

export { isInLiquidation, RegisterError } from './register/register.ts';
export type { RegisterCompany, RegisterSource } from './register/register.ts';
export { createLindasRegister } from './register/lindas.ts';
export { httpSparqlTransport } from './sparql.ts';
export type { SparqlResults, SparqlTransport } from './sparql.ts';

export {
  createWikidataDirectory,
  WebsiteDirectoryError,
} from './wikidata/wikidata.ts';
export type { WebsiteDirectory } from './wikidata/wikidata.ts';

export { DEFAULT_LIMITS, NetworkError } from './web/network.ts';
export type {
  CrawlLimits,
  Network,
  NetworkRequest,
  NetworkResponse,
} from './web/network.ts';
export { createNodeNetwork } from './web/node-network.ts';
export { isPublicAddress } from './web/address-policy.ts';
export { ROBOTS_TOKEN, USER_AGENT } from './web/identity.ts';
export { createCrawler } from './web/crawler.ts';
export type { Crawler } from './web/crawler.ts';
export type { FailureReason } from './web/crawl-stop.ts';

export { candidatesFor, guessCandidates } from './website/candidates.ts';
export type {
  Candidate,
  CandidateSource,
  CompanyName,
} from './website/candidates.ts';
export type {
  CompanyToCheck,
  EvidenceRule,
  WebsiteCheck,
  WebsiteOutcome,
} from './website/verify.ts';
export { checkCareerPage, checkCompany } from './pipeline/check-company.ts';
export type { CompanyCheck } from './pipeline/check-company.ts';
export type {
  CareerCheck,
  CareerOutcome,
} from './careers/check-career-page.ts';
export { detectPlatform, PLATFORM_NAMES } from './careers/platforms.ts';
export type { Platform } from './careers/platforms.ts';

export { openStore } from './store/store.ts';
export type { Store } from './store/store.ts';
export { readAllCompanies, readCompanies } from './store/read.ts';
export type { CompanyRecord } from './store/read.ts';
export { readSummary } from './store/summary.ts';
export type { Summary } from './store/summary.ts';
export { formatSummary } from './report/summary.ts';
export { readRuns } from './store/runs.ts';
export type { RunRecord } from './store/runs.ts';
