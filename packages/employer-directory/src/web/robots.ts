import robotsParser from 'robots-parser';
import { ROBOTS_TOKEN } from './identity.ts';

export interface RobotsRules {
  /** Whether the crawler may fetch the address. */
  allows(address: string): boolean;
  /** The Crawl-delay for the crawler, in milliseconds; 0 when there is none. */
  crawlDelayMs: number;
}

export const ALLOW_ALL: RobotsRules = { allows: () => true, crawlDelayMs: 0 };

export function parseRobots(robotsAddress: string, body: string): RobotsRules {
  const robots = robotsParser(robotsAddress, body);
  const delay = robots.getCrawlDelay(ROBOTS_TOKEN);
  const crawlDelayMs =
    typeof delay === 'number' && Number.isFinite(delay) && delay > 0
      ? delay * 1000
      : 0;
  return {
    allows: (address) => robots.isAllowed(address, ROBOTS_TOKEN) !== false,
    crawlDelayMs,
  };
}
