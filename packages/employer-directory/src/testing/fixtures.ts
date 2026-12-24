import type { CrawlLimits, RegisterCompany } from '../index.ts';
import type { FakeSite } from './fake-web.ts';

export const limits: CrawlLimits = {
  minIntervalMs: 20,
  pageTimeoutMs: 200,
  maxPagesPerCompany: 10,
  websitePageBudget: 8,
  maxRedirects: 5,
  maxBodyBytes: 2_000_000,
  maxCrawlDelayMs: 10_000,
};

export function company(
  id = 1,
  overrides: Partial<RegisterCompany> = {},
): RegisterCompany {
  const names = [
    'Quarzwerk',
    'Felsbogen',
    'Mondfalz',
    'Zinnwoge',
    'Glassteg',
    'Eiswinkel',
  ];
  return {
    registerId: String(id),
    uid: `CHE00000000${id}`,
    legalName: `${names[id - 1]} AG`,
    legalFormCode: '0106',
    legalFormName: 'Aktiengesellschaft',
    street: 'Musterweg 7',
    postcode: '8200',
    locality: 'Schaffhausen',
    municipalityId: '2939',
    municipalityName: 'Schaffhausen',
    canton: 'SH',
    purpose: 'Herstellung von Musterteilen.',
    ...overrides,
  };
}

export function offlineGuesses(...labels: string[]): Record<string, FakeSite> {
  return Object.fromEntries(
    labels.flatMap((label) =>
      ['ch', 'swiss', 'com'].map((tld) => [
        `${label}.${tld}`,
        { addresses: [] },
      ]),
    ),
  );
}

export const home = 'https://employer.example/';
export const uid = 'CHE-000.000.001';
export const careerLink = '<a href="/vacancies">Careers</a>';
