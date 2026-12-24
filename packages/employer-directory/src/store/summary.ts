import type { CantonCode } from '../cantons.ts';
import type { Platform } from '../careers/platforms.ts';
import type { FailureReason } from '../web/crawl-stop.ts';
import { poolOf } from './store.ts';
import type { Store } from './store.ts';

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

export const SOURCE =
  'Swiss commercial register (Zefix), linked data from lindas.admin.ch';

/** The order of failure reasons in data-model.md. */
export const FAILURE_REASONS: readonly FailureReason[] = [
  'timeout',
  'connection-error',
  'server-error',
  'rate-limited',
  'too-large',
  'robots-unavailable',
];

interface SummaryRow {
  in_liquidation: boolean;
  w_outcome: string | null;
  w_reason: string | null;
  w_failed_at: Date | null;
  w_failed_reason: FailureReason | null;
  k_outcome: string | null;
  k_platform: Platform | 'not-recognised' | null;
  k_reason: string | null;
  k_failed_at: Date | null;
  k_failed_reason: FailureReason | null;
}

/** null when the canton was never imported. */
export async function readSummary(
  store: Store,
  canton: CantonCode,
): Promise<Summary | null> {
  const pool = poolOf(store);
  const read = await pool.query<{ read_at: Date }>(
    `SELECT register_imported_at AS read_at FROM runs
      WHERE canton = $1 AND register_imported_at IS NOT NULL
      ORDER BY register_imported_at DESC, id DESC LIMIT 1`,
    [canton],
  );
  if (!read.rows.length) return null;

  const { rows } = await pool.query<SummaryRow>(
    `SELECT c.in_liquidation, w.outcome AS w_outcome, w.reason AS w_reason, w.failed_at AS w_failed_at,
            w.failed_reason AS w_failed_reason, k.outcome AS k_outcome, k.platform AS k_platform,
            k.reason AS k_reason, k.failed_at AS k_failed_at, k.failed_reason AS k_failed_reason
       FROM companies c
       LEFT JOIN website_results w ON w.register_id = c.register_id
       LEFT JOIN career_results k ON k.register_id = c.register_id
      WHERE c.canton = $1 AND c.registered`,
    [canton],
  );

  const summary: Summary = {
    canton,
    source: SOURCE,
    registerReadAt: read.rows[0].read_at,
    companies: rows.length,
    inLiquidation: 0,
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
    platforms: {
      refline: 0,
      umantis: 0,
      successfactors: 0,
      workday: 0,
      softgarden: 0,
      teamtailor: 0,
      personio: 0,
      smartrecruiters: 0,
      greenhouse: 0,
      lever: 0,
      'not-recognised': 0,
    },
    notYetChecked: 0,
    failedWebsiteChecks: {},
    failedCareerChecks: {},
  };
  const count = (
    record: Partial<Record<FailureReason, number>>,
    reason: FailureReason | null,
  ) => {
    if (reason) record[reason] = (record[reason] ?? 0) + 1;
  };

  for (const row of rows) {
    if (row.in_liquidation) {
      summary.inLiquidation++;
      continue;
    }
    summary.inShares++;
    if (row.w_outcome && row.w_outcome in summary.website)
      summary.website[row.w_outcome as keyof Summary['website']]++;
    if (row.k_outcome === 'found' || row.k_outcome === 'not-allowed') {
      summary.careerPages++;
      summary.platforms[row.k_platform ?? 'not-recognised']++;
    }
    const hasWebsite =
      row.w_outcome === 'verified' || row.w_outcome === 'group';
    if (!row.w_outcome || (hasWebsite && !row.k_outcome))
      summary.notYetChecked++;
    if (row.w_outcome === 'failed')
      count(summary.failedWebsiteChecks, row.w_reason as FailureReason | null);
    else if (row.w_failed_at)
      count(summary.failedWebsiteChecks, row.w_failed_reason);
    if (row.k_outcome === 'failed')
      count(summary.failedCareerChecks, row.k_reason as FailureReason | null);
    else if (row.k_failed_at)
      count(summary.failedCareerChecks, row.k_failed_reason);
  }
  return summary;
}
