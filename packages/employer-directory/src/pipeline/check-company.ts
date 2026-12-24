import {
  checkCareerPageWith,
  findCareerPage,
} from '../careers/check-career-page.ts';
import type { CareerCheck } from '../careers/check-career-page.ts';
import type { Crawler } from '../web/crawler.ts';
import type { Candidate } from '../website/candidates.ts';
import { verifyWebsite } from '../website/verify.ts';
import type { CompanyToCheck, WebsiteCheck } from '../website/verify.ts';

export interface CompanyCheck {
  website: WebsiteCheck;
  /** null unless the website is verified or group */
  career: CareerCheck | null;
  /** every page requested for this company, robots.txt excluded; length <= limits.maxPagesPerCompany */
  pagesVisited: string[];
}

/**
 * Verifies candidates in order (FR-005), then looks for the career page (FR-007, FR-008). `onWebsite` is called and
 * awaited once the website check has ended, before the career search starts, so that the result can be stored.
 */
export async function checkCompany(
  company: CompanyToCheck,
  candidates: readonly Candidate[],
  crawler: Crawler,
  signal: AbortSignal,
  onWebsite?: (website: WebsiteCheck) => Promise<void>,
): Promise<CompanyCheck> {
  const session = crawler.session(signal);
  const { limits } = crawler;
  const {
    check: website,
    pages,
    failure,
  } = await verifyWebsite(
    company,
    candidates,
    session,
    limits.websitePageBudget,
  );
  await onWebsite?.(website);
  const career =
    website.outcome === 'verified' || website.outcome === 'group'
      ? await findCareerPage(session, pages, limits.maxPagesPerCompany, failure)
      : null;
  return { website, career, pagesVisited: session.visited };
}

/**
 * Looks for the career page only, on a website that an earlier run already verified (`verified` or `group`).
 * Used when a company has `career_due` but not `website_due`. Reads the website's home, legal notice and contact pages
 * again to find career links, because page contents aren't stored, but doesn't verify the website again.
 */
export function checkCareerPage(
  website: string,
  crawler: Crawler,
  signal: AbortSignal,
): Promise<{ career: CareerCheck; pagesVisited: string[] }> {
  return checkCareerPageWith(crawler, signal, website);
}
