import type { CareerCheck } from '../careers/check-career-page.ts';
import type { WebsiteCheck } from '../website/verify.ts';
import { poolOf } from './store.ts';
import type { Store } from './store.ts';

async function inTransaction(
  store: Store,
  work: (query: ReturnType<typeof bind>) => Promise<void>,
): Promise<void> {
  const client = await poolOf(store).connect();
  try {
    await client.query('BEGIN');
    await work(bind(client));
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function bind(client: {
  query: (text: string, values?: unknown[]) => unknown;
}) {
  return (text: string, values?: unknown[]) =>
    client.query(text, values) as Promise<unknown>;
}

/**
 * Stores the end of a website check (data-model.md, "Checks"). A completed check replaces the result; a failed one is
 * recorded next to an earlier completed result, or stored as `failed` when there is none.
 */
export async function saveWebsiteCheck(
  store: Store,
  registerId: string,
  check: WebsiteCheck,
  now: Date,
): Promise<void> {
  await inTransaction(store, async (query) => {
    if (check.outcome === 'failed') {
      await query(
        `INSERT INTO website_results (register_id, outcome, reason, checked_at)
         VALUES ($1, 'failed', $2::text, $3)
         ON CONFLICT (register_id) DO UPDATE SET
           failed_at = CASE WHEN website_results.outcome = 'failed' THEN website_results.failed_at ELSE $3 END,
           failed_reason = CASE WHEN website_results.outcome = 'failed' THEN website_results.failed_reason ELSE $2::text END,
           reason = CASE WHEN website_results.outcome = 'failed' THEN $2::text ELSE website_results.reason END,
           checked_at = CASE WHEN website_results.outcome = 'failed' THEN $3 ELSE website_results.checked_at END`,
        [registerId, check.reason, now],
      );
      return;
    }
    const evidence = 'evidencePage' in check;
    await query(
      `INSERT INTO website_results (register_id, outcome, address, candidate_source, evidence_page, evidence_rule,
          reason, checked_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (register_id) DO UPDATE SET
         outcome = EXCLUDED.outcome, address = EXCLUDED.address, candidate_source = EXCLUDED.candidate_source,
         evidence_page = EXCLUDED.evidence_page, evidence_rule = EXCLUDED.evidence_rule,
         reason = EXCLUDED.reason, checked_at = EXCLUDED.checked_at, failed_at = NULL, failed_reason = NULL`,
      [
        registerId,
        check.outcome,
        check.address,
        check.source,
        evidence ? check.evidencePage : null,
        evidence ? check.evidenceRule : null,
        'reason' in check ? check.reason : null,
        now,
      ],
    );
    const hasWebsite =
      check.outcome === 'verified' || check.outcome === 'group';
    await query(
      'UPDATE companies SET website_due = false, career_due = $2 WHERE register_id = $1',
      [registerId, hasWebsite],
    );
    if (!hasWebsite)
      await query('DELETE FROM career_results WHERE register_id = $1', [
        registerId,
      ]);
  });
}

/** Stores the end of a career page check, the same way as for websites. */
export async function saveCareerCheck(
  store: Store,
  registerId: string,
  check: CareerCheck,
  now: Date,
): Promise<void> {
  await inTransaction(store, async (query) => {
    if (check.outcome === 'failed') {
      await query(
        `INSERT INTO career_results (register_id, outcome, reason, checked_at)
         VALUES ($1, 'failed', $2::text, $3)
         ON CONFLICT (register_id) DO UPDATE SET
           failed_at = CASE WHEN career_results.outcome = 'failed' THEN career_results.failed_at ELSE $3 END,
           failed_reason = CASE WHEN career_results.outcome = 'failed' THEN career_results.failed_reason ELSE $2::text END,
           reason = CASE WHEN career_results.outcome = 'failed' THEN $2::text ELSE career_results.reason END,
           checked_at = CASE WHEN career_results.outcome = 'failed' THEN $3 ELSE career_results.checked_at END`,
        [registerId, check.reason, now],
      );
      return;
    }
    await query(
      `INSERT INTO career_results (register_id, outcome, address, platform, reason, checked_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (register_id) DO UPDATE SET
         outcome = EXCLUDED.outcome, address = EXCLUDED.address, platform = EXCLUDED.platform,
         reason = EXCLUDED.reason, checked_at = EXCLUDED.checked_at, failed_at = NULL, failed_reason = NULL`,
      [
        registerId,
        check.outcome,
        'address' in check ? check.address : null,
        'platform' in check ? check.platform : null,
        'reason' in check ? check.reason : null,
        now,
      ],
    );
    await query(
      'UPDATE companies SET career_due = false WHERE register_id = $1',
      [registerId],
    );
  });
}

/** The address of a company's verified or group website, if it has one. */
export async function storedWebsite(
  store: Store,
  registerId: string,
): Promise<string | null> {
  const { rows } = await poolOf(store).query<{ address: string | null }>(
    `SELECT address FROM website_results
      WHERE register_id = $1 AND outcome IN ('verified', 'group')`,
    [registerId],
  );
  return rows[0]?.address ?? null;
}

/** A company whose stored website is not verified or group has nothing to look for. */
export async function clearCareerDue(
  store: Store,
  registerId: string,
): Promise<void> {
  await poolOf(store).query(
    'UPDATE companies SET career_due = false WHERE register_id = $1',
    [registerId],
  );
}
