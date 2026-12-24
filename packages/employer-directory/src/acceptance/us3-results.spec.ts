import { expect, test } from 'vitest';
import { formatSummary, openStore, readSummary } from '../index.ts';
import type { Summary } from '../index.ts';
import { databasePerFile } from '../testing/acceptance.ts';

const db = databasePerFile();
const date = new Date('2026-12-24T12:00:00Z');
const expected: Summary = {
  canton: 'SH',
  source: 'Swiss commercial register (Zefix), linked data from lindas.admin.ch',
  registerReadAt: date,
  companies: 9,
  inLiquidation: 1,
  inShares: 8,
  website: {
    verified: 1,
    group: 1,
    unverified: 1,
    'not-found': 1,
    'not-allowed': 1,
    'needs-browser': 1,
  },
  careerPages: 2,
  platforms: {
    refline: 0,
    umantis: 0,
    successfactors: 0,
    workday: 1,
    softgarden: 0,
    teamtailor: 0,
    personio: 0,
    smartrecruiters: 0,
    greenhouse: 0,
    lever: 0,
    'not-recognised': 1,
  },
  notYetChecked: 1,
  failedWebsiteChecks: { timeout: 1, 'server-error': 1 },
  failedCareerChecks: { 'connection-error': 1 },
};

test('US3/AC1: reads every count, including retained results and failure reasons, excluding liquidation and removed companies', async () => {
  const store = await openStore(db.name);
  try {
    const client = await db.connect();
    try {
      await client.query(
        `
        INSERT INTO companies (register_id, legal_name, legal_form_code, legal_form_name, municipality_id,
          municipality_name, canton, in_liquidation, registered, first_imported_at, last_imported_at, website_due, career_due)
        SELECT n::text, 'Fixture ' || n, '0106', 'AG', '2939', 'Schaffhausen', 'SH', n = 9, n <> 10, $1::timestamptz, $1::timestamptz,
          n IN (7,8,9), n IN (1,9)
        FROM generate_series(1,10) n`,
        [date],
      );
      await client.query(
        `
        INSERT INTO website_results (register_id, outcome, address, candidate_source, evidence_page, evidence_rule,
          checked_at, reason, failed_at, failed_reason)
        SELECT id, outcome, CASE WHEN outcome NOT IN ('not-found','failed') THEN 'https://fixture.example/' END,
          CASE WHEN outcome NOT IN ('not-found','failed') THEN 'wikidata' END,
          CASE WHEN outcome IN ('verified','group') THEN 'https://fixture.example/' END,
          CASE outcome WHEN 'verified' THEN 'uid' WHEN 'group' THEN 'name-and-postcode-other-uid' END, $1::timestamptz, reason,
          CASE WHEN failed_reason IS NOT NULL THEN $1::timestamptz + interval '1 hour' END, failed_reason
        FROM (VALUES ('1','verified',NULL,'timeout'), ('2','group',NULL,NULL),
          ('3','unverified','no-identity-match',NULL), ('4','not-found','no-dns',NULL),
          ('5','not-allowed','robots',NULL), ('6','needs-browser','little-content',NULL),
          ('7','failed','server-error',NULL), ('9','verified',NULL,'timeout'), ('10','verified',NULL,NULL))
          AS rows(id, outcome, reason, failed_reason)`,
        [date],
      );
      await client.query(
        `
        INSERT INTO career_results (register_id, outcome, address, platform, checked_at, failed_at, failed_reason)
        SELECT id, outcome, 'https://fixture.example/jobs', platform, $1::timestamptz,
          CASE WHEN failed_reason IS NOT NULL THEN $1::timestamptz + interval '1 hour' END, failed_reason
        FROM (VALUES ('1','found','workday','connection-error'), ('2','not-allowed','not-recognised',NULL),
          ('9','found','refline','connection-error'), ('10','found','lever',NULL)) AS rows(id,outcome,platform,failed_reason)`,
        [date],
      );
      await client.query(
        `
        INSERT INTO runs (canton, full_recheck, status, started_at, ended_at, register_imported_at,
          companies_to_check, companies_done, companies_failed)
        VALUES ('SH', false, 'completed', $1::timestamptz, $1::timestamptz, $1::timestamptz, 7, 7, 2),
          ('SH', false, 'failed', $1::timestamptz + interval '1 hour', $1::timestamptz + interval '1 hour', NULL, 0, 0, 0)`,
        [date],
      );
    } finally {
      await client.end();
    }
    expect(await readSummary(store, 'SH')).toEqual(expected);
  } finally {
    await store.close();
  }
});

test('US3/AC1: formats every count and share with the register source and date', () => {
  expect(formatSummary(expected).trimEnd()).toBe(`Canton SH (Schaffhausen)
Source: Swiss commercial register (Zefix), linked data from lindas.admin.ch, read 2026-12-24
Companies: 9
In liquidation, not in the shares: 1
Companies in the shares: 8
Verified website: 1 (12.5%)
Group website: 1 (12.5%)
Unverified website: 1 (12.5%)
No website found: 1 (12.5%)
Website not allowed: 1 (12.5%)
Website needs a browser: 1 (12.5%)
Career page: 2 (25.0%)
Career page on Refline: 0 (0.0%)
Career page on Umantis: 0 (0.0%)
Career page on SuccessFactors: 0 (0.0%)
Career page on Workday: 1 (12.5%)
Career page on softgarden: 0 (0.0%)
Career page on Teamtailor: 0 (0.0%)
Career page on Personio: 0 (0.0%)
Career page on SmartRecruiters: 0 (0.0%)
Career page on Greenhouse: 0 (0.0%)
Career page on Lever: 0 (0.0%)
Career page, platform not recognised: 1 (12.5%)
Not yet checked: 1
Failed website checks: 2
Failed website checks (timeout): 1
Failed website checks (server-error): 1
Failed career page checks: 1
Failed career page checks (connection-error): 1`);
});

test('US3/AC1: returns no summary for a canton never imported', async () => {
  const store = await openStore(db.name);
  try {
    expect(await readSummary(store, 'SH')).toBeNull();
  } finally {
    await store.close();
  }
});

test('US3/AC1: shows zero shares when the only registered companies are in liquidation', () => {
  const summary: Summary = {
    ...expected,
    companies: 1,
    inLiquidation: 1,
    inShares: 0,
    website: {
      verified: 0,
      group: 0,
      unverified: 0,
      'not-found': 0,
      'not-allowed': 0,
      'needs-browser': 0,
    },
    careerPages: 0,
    platforms: { ...expected.platforms, workday: 0, 'not-recognised': 0 },
    notYetChecked: 0,
    failedWebsiteChecks: {},
    failedCareerChecks: {},
  };
  const shares = formatSummary(summary)
    .split('\n')
    .filter((line) => line.endsWith('%)'));
  expect(shares).toHaveLength(18);
  expect(shares.every((line) => line.endsWith(': 0 (0.0%)'))).toBe(true);
});
