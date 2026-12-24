import { cleanAddress } from '../web/addresses.ts';
import { CrawlStop } from '../web/crawl-stop.ts';
import type { FailureReason } from '../web/crawl-stop.ts';
import type { CrawlSession } from '../web/crawler.ts';
import {
  containsPhrase,
  findUids,
  normalise,
  normaliseStreets,
  withoutLegalForm,
} from '../web/text.ts';
import type { Candidate, CandidateSource } from './candidates.ts';
import { isParkedPage } from './excluded-sites.ts';
import { needsBrowser, readSecondaryPages } from './site-pages.ts';
import type { SitePage } from './site-pages.ts';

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

export interface VerifiedWebsite {
  check: WebsiteCheck;
  /** The pages that were read on the chosen website: home page, legal notice and contact page. */
  pages: SitePage[];
  /** A temporary failure while reading the legal notice or contact page of the chosen website, if any. */
  failure: FailureReason | null;
}

interface Inspection {
  check: WebsiteCheck | null;
  /** Why a candidate was left out, when `check` is null. */
  dropped?: string;
  pages: SitePage[];
  failure?: FailureReason | null;
}

const PRIORITY: Record<WebsiteOutcome, number> = {
  verified: 0,
  group: 1,
  failed: 2,
  unverified: 3,
  'needs-browser': 4,
  'not-allowed': 5,
  'not-found': 6,
};

function nameOf(legalName: string): string {
  return normalise(
    legalName.replace(
      /\s+(?:in liquidation|en liquidation|in liquidazione)\b.*$/i,
      '',
    ),
  );
}

const NOT_A_STREET = ['c o', 'postfach', 'case postale', 'casella postale'];

/**
 * The lines of the register's street that can show where a company is: each normalised by itself, with a house
 * number, and without c/o and PO box lines.
 */
function streetLinesOf(street: string | null): string[] {
  if (!street) return [];
  return street
    .split(/\r\n|[\n\r\u2028\u2029]/)
    .map((line) => normaliseStreets(line))
    .filter(
      (line) =>
        /\d/.test(line) &&
        !NOT_A_STREET.some((marker) => containsPhrase(line, marker)),
    );
}

/** FR-005: the rules that decide whose website a candidate is, over the pages that were read. */
function judge(
  company: CompanyToCheck,
  candidate: Candidate,
  address: string,
  pages: SitePage[],
): WebsiteCheck {
  const name = nameOf(company.legalName);
  const postcode = company.postcode ? normalise(company.postcode) : '';
  const own = company.uid?.toUpperCase() ?? null;
  const shortName = withoutLegalForm(name);
  const streetLines = streetLinesOf(company.street);
  const facts = pages.map((entry) => {
    const text = normalise(entry.page.text);
    const streets = normaliseStreets(entry.page.text);
    const hasStreet = streetLines.some((line) => containsPhrase(streets, line));
    return {
      url: entry.url,
      uids: findUids(entry.page.text),
      together:
        postcode !== '' &&
        containsPhrase(text, name) &&
        containsPhrase(text, postcode),
      togetherByStreet:
        hasStreet &&
        (containsPhrase(text, name) ||
          (shortName !== null &&
            postcode !== '' &&
            containsPhrase(text, shortName) &&
            containsPhrase(text, postcode))),
    };
  });

  const withUid = own ? facts.find((fact) => fact.uids.has(own)) : undefined;
  if (withUid)
    return {
      outcome: 'verified',
      address,
      source: candidate.source,
      evidencePage: withUid.url,
      evidenceRule: 'uid',
    };
  const anyUid = facts.some((fact) => fact.uids.size > 0);
  const together = facts.find((fact) => fact.together);
  if (together)
    return {
      outcome: anyUid ? 'group' : 'verified',
      address,
      source: candidate.source,
      evidencePage: together.url,
      evidenceRule: anyUid
        ? 'name-and-postcode-other-uid'
        : 'name-and-postcode',
    };
  const byStreet = facts.find((fact) => fact.togetherByStreet);
  if (byStreet)
    return {
      outcome: anyUid ? 'group' : 'verified',
      address,
      source: candidate.source,
      evidencePage: byStreet.url,
      evidenceRule: anyUid ? 'name-and-street-other-uid' : 'name-and-street',
    };
  return {
    outcome: 'unverified',
    address,
    source: candidate.source,
    reason: 'no-identity-match',
  };
}

function safeAddress(address: string): string {
  try {
    return cleanAddress(address);
  } catch {
    return address;
  }
}

async function inspect(
  company: CompanyToCheck,
  candidate: Candidate,
  session: CrawlSession,
  budget: number,
): Promise<Inspection> {
  const fallback = safeAddress(candidate.address);
  try {
    const home = await session.page(candidate.address, budget);
    if (isParkedPage(home.page.text))
      return { check: null, dropped: 'excluded-site', pages: [] };
    if (needsBrowser(home.page)) {
      const homeOnly = [{ url: home.url, page: home.page }];
      const decided = judge(company, candidate, home.url, homeOnly);
      if (decided.outcome !== 'unverified')
        return { check: decided, pages: homeOnly };
      return {
        check: {
          outcome: 'needs-browser',
          address: home.url,
          source: candidate.source,
          reason: 'little-content',
        },
        pages: [],
      };
    }
    const secondary = await readSecondaryPages(session, home, budget);
    const pages = [{ url: home.url, page: home.page }, ...secondary.pages];
    const check = judge(company, candidate, home.url, pages);
    // A page that couldn't be read may show another company's UID: only a match on the company's own UID is certain.
    const certain =
      (check.outcome === 'verified' || check.outcome === 'group') &&
      check.evidenceRule === 'uid';
    if (secondary.failure && !certain)
      return {
        check: { outcome: 'failed', reason: secondary.failure },
        pages: [],
      };
    return { check, pages, failure: secondary.failure };
  } catch (error) {
    if (!(error instanceof CrawlStop)) throw error;
    const { stop } = error;
    if (stop.type === 'failed')
      return {
        check: { outcome: 'failed', reason: stop.reason },
        pages: [],
      };
    if (stop.type === 'not-allowed')
      return {
        check: {
          outcome: 'not-allowed',
          address: fallback,
          source: candidate.source,
          reason: stop.reason,
        },
        pages: [],
      };
    return { check: null, dropped: stop.reason, pages: [] };
  }
}

/**
 * Verifies the candidates in order and combines them into one result: verified, group website, failed, unverified,
 * needs a browser, not allowed, not found, best first. The search ends at the first verified website or when the
 * website's share of the page budget is used up.
 */
export async function verifyWebsite(
  company: CompanyToCheck,
  candidates: readonly Candidate[],
  session: CrawlSession,
  budget: number,
): Promise<VerifiedWebsite> {
  let best: Inspection | null = null;
  let dropped: string | null = null;
  for (const candidate of candidates) {
    if (session.visited.length >= budget) break;
    const result = await inspect(company, candidate, session, budget);
    if (!result.check) {
      if (!dropped || dropped === 'no-dns') dropped = result.dropped ?? dropped;
      continue;
    }
    if (
      !best ||
      !best.check ||
      PRIORITY[result.check.outcome] < PRIORITY[best.check.outcome]
    )
      best = result;
    if (result.check.outcome === 'verified') break;
  }
  if (best?.check)
    return {
      check: best.check,
      pages: best.pages,
      failure: best.failure ?? null,
    };
  return {
    check: {
      outcome: 'not-found',
      address: null,
      source: null,
      reason: candidates.length ? (dropped ?? 'unreachable') : 'no-candidates',
    },
    pages: [],
    failure: null,
  };
}
