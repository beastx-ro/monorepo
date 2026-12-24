import type { CantonCode } from '../cantons.ts';
import type { CareerOutcome } from '../careers/check-career-page.ts';
import type { Platform } from '../careers/platforms.ts';
import type { FailureReason } from '../web/crawl-stop.ts';
import type { CandidateSource } from '../website/candidates.ts';
import type { EvidenceRule, WebsiteOutcome } from '../website/verify.ts';
import { poolOf } from './store.ts';
import type { Store } from './store.ts';

/** One company with its results. `website` is set only for `verified` and `group`, `websiteCheckedAddress` for any outcome with an address. */
export interface CompanyRecord {
  registerId: string;
  uid: string | null; // 'CHE242294601'
  legalName: string;
  legalFormCode: string;
  legalForm: string;
  street: string | null;
  postcode: string | null;
  locality: string | null;
  municipality: string;
  municipalityId: string;
  canton: CantonCode;
  purpose: string | null;
  inLiquidation: boolean;
  website: string | null;
  websiteOutcome: WebsiteOutcome | null;
  websiteCheckedAddress: string | null;
  websiteSource: CandidateSource | null;
  websiteEvidencePage: string | null;
  websiteEvidenceRule: EvidenceRule | null;
  websiteReason: string | null;
  websiteCheckedAt: Date | null;
  websiteFailedAt: Date | null;
  websiteFailedReason: FailureReason | null;
  careerPage: string | null;
  careerOutcome: CareerOutcome | null;
  careerPlatform: Platform | 'not-recognised' | null;
  careerReason: string | null;
  careerCheckedAt: Date | null;
  careerFailedAt: Date | null;
  careerFailedReason: FailureReason | null;
}

const SELECT = `
  SELECT c.register_id, c.uid, c.legal_name, c.legal_form_code, c.legal_form_name, c.street, c.postcode,
         c.locality, c.municipality_name, c.municipality_id, c.canton, c.purpose, c.in_liquidation, c.registered,
         w.outcome AS w_outcome, w.address AS w_address, w.candidate_source AS w_source,
         w.evidence_page AS w_evidence_page, w.evidence_rule AS w_evidence_rule, w.reason AS w_reason,
         w.checked_at AS w_checked_at, w.failed_at AS w_failed_at, w.failed_reason AS w_failed_reason,
         k.outcome AS k_outcome, k.address AS k_address, k.platform AS k_platform, k.reason AS k_reason,
         k.checked_at AS k_checked_at, k.failed_at AS k_failed_at, k.failed_reason AS k_failed_reason
    FROM companies c
    LEFT JOIN website_results w ON w.register_id = c.register_id
    LEFT JOIN career_results k ON k.register_id = c.register_id`;

function toRecord(
  row: Record<string, unknown>,
): CompanyRecord & { registered: boolean } {
  const outcome = row['w_outcome'] as WebsiteOutcome | null;
  return {
    registerId: row['register_id'] as string,
    uid: row['uid'] as string | null,
    legalName: row['legal_name'] as string,
    legalFormCode: row['legal_form_code'] as string,
    legalForm: row['legal_form_name'] as string,
    street: row['street'] as string | null,
    postcode: row['postcode'] as string | null,
    locality: row['locality'] as string | null,
    municipality: row['municipality_name'] as string,
    municipalityId: row['municipality_id'] as string,
    canton: row['canton'] as CantonCode,
    purpose: row['purpose'] as string | null,
    inLiquidation: row['in_liquidation'] as boolean,
    registered: row['registered'] as boolean,
    website:
      outcome === 'verified' || outcome === 'group'
        ? (row['w_address'] as string | null)
        : null,
    websiteOutcome: outcome,
    websiteCheckedAddress: row['w_address'] as string | null,
    websiteSource: row['w_source'] as CandidateSource | null,
    websiteEvidencePage: row['w_evidence_page'] as string | null,
    websiteEvidenceRule: row['w_evidence_rule'] as EvidenceRule | null,
    websiteReason: row['w_reason'] as string | null,
    websiteCheckedAt: row['w_checked_at'] as Date | null,
    websiteFailedAt: row['w_failed_at'] as Date | null,
    websiteFailedReason: row['w_failed_reason'] as FailureReason | null,
    careerPage: row['k_address'] as string | null,
    careerOutcome: row['k_outcome'] as CareerOutcome | null,
    careerPlatform: row['k_platform'] as Platform | 'not-recognised' | null,
    careerReason: row['k_reason'] as string | null,
    careerCheckedAt: row['k_checked_at'] as Date | null,
    careerFailedAt: row['k_failed_at'] as Date | null,
    careerFailedReason: row['k_failed_reason'] as FailureReason | null,
  };
}

/** Registered companies of the canton, ordered by legal name and register ID. For tests and checks. */
export async function readCompanies(
  store: Store,
  canton: CantonCode,
): Promise<CompanyRecord[]> {
  const { rows } = await poolOf(store).query(
    `${SELECT} WHERE c.canton = $1 AND c.registered ORDER BY c.legal_name, c.register_id`,
    [canton],
  );
  return rows.map((row) => {
    const { registered, ...record } = toRecord(row);
    void registered;
    return record;
  });
}

/** Every company of the canton, including those no longer registered, with `registered`. For tests and checks. */
export async function readAllCompanies(
  store: Store,
  canton: CantonCode,
): Promise<(CompanyRecord & { registered: boolean })[]> {
  const { rows } = await poolOf(store).query(
    `${SELECT} WHERE c.canton = $1 ORDER BY c.legal_name, c.register_id`,
    [canton],
  );
  return rows.map(toRecord);
}
