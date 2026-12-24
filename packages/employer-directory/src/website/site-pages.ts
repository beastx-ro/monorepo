import {
  findLegalLink,
  isContactLink,
  isLegalLink,
} from '../careers/career-links.ts';
import { sameSite } from '../web/addresses.ts';
import { CrawlStop } from '../web/crawl-stop.ts';
import type { FailureReason } from '../web/crawl-stop.ts';
import type { CrawlSession, FetchedPage } from '../web/crawler.ts';
import type { ParsedPage } from '../web/html.ts';

/** A page of a company's website that was read: its final address and what is on it. */
export interface SitePage {
  url: string;
  page: ParsedPage;
}

const LITTLE_CONTENT = 200;

/** Almost no content without scripts: little visible text, a script, and no legal notice or contact link. */
export function needsBrowser(page: ParsedPage): boolean {
  return (
    page.text.length < LITTLE_CONTENT &&
    page.hasScript &&
    !page.links.some((link) => isLegalLink(link) || isContactLink(link))
  );
}

function withoutHash(address: string): string {
  const url = new URL(address);
  url.hash = '';
  return url.href;
}

/**
 * Reads the legal notice page and the contact page that the home page links to on the same site. A page that can't be
 * read is left out; `failure` is the reason of a temporary failure, if one happened.
 */
export async function readSecondaryPages(
  session: CrawlSession,
  home: FetchedPage,
  budget: number,
): Promise<{ pages: SitePage[]; failure: FailureReason | null }> {
  const homeUrl = new URL(home.url);
  const homeAddress = withoutHash(home.url);
  const candidates = home.page.links.filter((link) => {
    try {
      const url = new URL(link.href);
      return (
        sameSite(url.hostname, homeUrl.hostname) &&
        withoutHash(link.href) !== homeAddress
      );
    } catch {
      return false;
    }
  });
  const legal = findLegalLink(candidates);
  const contact = candidates.find(
    (link) =>
      isContactLink(link) &&
      (!legal || withoutHash(link.href) !== withoutHash(legal.href)),
  );

  const pages: SitePage[] = [];
  let failure: FailureReason | null = null;
  for (const link of [legal, contact]) {
    if (!link) continue;
    try {
      const fetched = await session.page(link.href, budget);
      if (sameSite(new URL(fetched.url).hostname, homeUrl.hostname))
        pages.push({ url: fetched.url, page: fetched.page });
    } catch (error) {
      if (!(error instanceof CrawlStop)) throw error;
      if (error.stop.type === 'failed') failure ??= error.stop.reason;
    }
  }
  return { pages, failure };
}
