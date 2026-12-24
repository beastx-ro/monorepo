import { cleanAddress } from '../web/addresses.ts';
import { CrawlStop } from '../web/crawl-stop.ts';
import type { FailureReason } from '../web/crawl-stop.ts';
import type { CrawlSession, Crawler } from '../web/crawler.ts';
import { needsBrowser, readSecondaryPages } from '../website/site-pages.ts';
import type { SitePage } from '../website/site-pages.ts';
import { bestCareerLink } from './career-links.ts';
import type { SourceLink } from './career-links.ts';
import { detectPlatform } from './platforms.ts';
import type { Platform } from './platforms.ts';

export type CareerOutcome =
  'found' | 'not-found' | 'not-allowed' | 'needs-browser' | 'failed';

export type CareerCheck =
  | {
      outcome: 'found' | 'not-allowed';
      address: string;
      platform: Platform | 'not-recognised';
    }
  | { outcome: 'needs-browser'; address: string; reason: string }
  | { outcome: 'not-found'; reason: string }
  | { outcome: 'failed'; reason: FailureReason };

/** Looks for a career link on the pages that were read, follows the best one and recognises its platform. */
export async function findCareerPage(
  session: CrawlSession,
  pages: readonly SitePage[],
  budget: number,
  /** A temporary failure while reading the website's other pages: without a career link it makes the check fail. */
  failure: FailureReason | null = null,
): Promise<CareerCheck> {
  const links: SourceLink[] = pages.flatMap((entry, page) =>
    entry.page.links.map((link, order) => ({ ...link, page, order })),
  );
  const link = bestCareerLink(links);
  if (!link)
    return failure
      ? { outcome: 'failed', reason: failure }
      : { outcome: 'not-found', reason: 'no-career-link' };
  const recognised = (address: string, html = '') =>
    detectPlatform({ address, html });
  try {
    const career = await session.page(link.href, budget);
    const platform =
      recognised(career.url, career.html) ?? recognised(link.href);
    if (!platform && needsBrowser(career.page))
      return {
        outcome: 'needs-browser',
        address: career.url,
        reason: 'little-content',
      };
    return {
      outcome: 'found',
      address: career.url,
      platform: platform ?? 'not-recognised',
    };
  } catch (error) {
    if (!(error instanceof CrawlStop)) throw error;
    const { stop } = error;
    if (stop.type === 'failed')
      return { outcome: 'failed', reason: stop.reason };
    if (stop.type === 'not-allowed') {
      let address = link.href;
      try {
        address = cleanAddress(link.href);
      } catch {
        // keep the address as it is
      }
      return {
        outcome: 'not-allowed',
        address,
        platform: recognised(address) ?? 'not-recognised',
      };
    }
    return { outcome: 'not-found', reason: stop.reason };
  }
}

/**
 * Looks for the career page only, on a website that an earlier run already verified (`verified` or `group`).
 * Reads the website's home, legal notice and contact pages again to find career links, because page contents aren't
 * stored, but doesn't verify the website again.
 */
export async function checkCareerPageWith(
  crawler: Crawler,
  signal: AbortSignal,
  website: string,
): Promise<{ career: CareerCheck; pagesVisited: string[] }> {
  const session = crawler.session(signal);
  const budget = crawler.limits.maxPagesPerCompany;
  let career: CareerCheck;
  try {
    const home = await session.page(website, budget);
    const secondary = await readSecondaryPages(session, home, budget);
    career = await findCareerPage(
      session,
      [{ url: home.url, page: home.page }, ...secondary.pages],
      budget,
      secondary.failure,
    );
  } catch (error) {
    if (!(error instanceof CrawlStop)) throw error;
    const { stop } = error;
    career =
      stop.type === 'failed'
        ? { outcome: 'failed', reason: stop.reason }
        : { outcome: 'not-found', reason: stop.reason };
  }
  return { career, pagesVisited: session.visited };
}
