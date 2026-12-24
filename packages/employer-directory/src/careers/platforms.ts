import { parseHtml } from '../web/html.ts';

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

export const PLATFORM_NAMES: Readonly<Record<Platform, string>> = {
  refline: 'Refline',
  umantis: 'Umantis',
  successfactors: 'SuccessFactors',
  workday: 'Workday',
  softgarden: 'softgarden',
  teamtailor: 'Teamtailor',
  personio: 'Personio',
  smartrecruiters: 'SmartRecruiters',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
};

const HOSTS: Readonly<Record<Platform, readonly string[]>> = {
  refline: ['refline.ch'],
  umantis: ['umantis.com'],
  successfactors: [
    'successfactors.com',
    'successfactors.eu',
    'sapsf.com',
    'sapsf.eu',
  ],
  workday: ['myworkdayjobs.com', 'myworkdaysite.com', 'myworkday.com'],
  softgarden: ['softgarden.io', 'softgarden.de'],
  teamtailor: ['teamtailor.com', 'teamtailor-cdn.com'],
  personio: ['personio.de', 'personio.com'],
  smartrecruiters: ['smartrecruiters.com'],
  greenhouse: ['greenhouse.io'],
  lever: ['lever.co'],
};

function platformOfAddress(address: string): Platform | null {
  let host: string;
  try {
    host = new URL(address).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
  for (const [platform, patterns] of Object.entries(HOSTS))
    if (
      patterns.some(
        (pattern) => host === pattern || host.endsWith(`.${pattern}`),
      )
    )
      return platform as Platform;
  return null;
}

/** Recognises the platform from a career page's final address and HTML. */
export function detectPlatform(page: {
  address: string;
  html: string;
}): Platform | null {
  const fromAddress = platformOfAddress(page.address);
  if (fromAddress) return fromAddress;
  if (!page.html) return null;
  const parsed = parseHtml(page.html, page.address);
  for (const group of [
    parsed.iframes,
    parsed.scripts,
    parsed.links.map((link) => link.href),
  ])
    for (const address of group) {
      const platform = platformOfAddress(address);
      if (platform) return platform;
    }
  return null;
}
