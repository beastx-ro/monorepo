import type { CantonCode } from '../cantons.ts';
import { poolOf } from './store.ts';
import type { Store } from './store.ts';

export type RunStatus = 'running' | 'completed' | 'interrupted' | 'failed';

export interface RunRecord {
  id: number;
  canton: CantonCode;
  fullRecheck: boolean;
  status: RunStatus;
  startedAt: Date;
  endedAt: Date | null;
  companiesToCheck: number;
  companiesDone: number;
  companiesFailed: number;
  reason: string | null;
}

/** Runs that say `running` while their canton's lock was free were left by a process that died. */
export async function markAbandonedRuns(
  store: Store,
  canton: CantonCode,
  now: Date,
): Promise<void> {
  await poolOf(store).query(
    `UPDATE runs SET status = 'interrupted', ended_at = $2
      WHERE canton = $1 AND status = 'running'`,
    [canton, now],
  );
}

export async function startRun(
  store: Store,
  canton: CantonCode,
  fullRecheck: boolean,
  now: Date,
): Promise<number> {
  const { rows } = await poolOf(store).query<{ id: string }>(
    `INSERT INTO runs (canton, full_recheck, status, started_at)
     VALUES ($1, $2, 'running', $3) RETURNING id`,
    [canton, fullRecheck, now],
  );
  return Number(rows[0].id);
}

export async function markRegisterRead(
  store: Store,
  id: number,
  now: Date,
  companiesToCheck: number,
): Promise<void> {
  await poolOf(store).query(
    'UPDATE runs SET register_imported_at = $2, companies_to_check = $3 WHERE id = $1',
    [id, now, companiesToCheck],
  );
}

export async function saveProgress(
  store: Store,
  id: number,
  done: number,
  failed: number,
): Promise<void> {
  await poolOf(store).query(
    'UPDATE runs SET companies_done = $2, companies_failed = $3 WHERE id = $1',
    [id, done, failed],
  );
}

export async function finishRun(
  store: Store,
  id: number,
  status: Exclude<RunStatus, 'running'>,
  now: Date,
  progress: { done: number; failed: number },
  reason?: string,
): Promise<void> {
  await poolOf(store).query(
    `UPDATE runs SET status = $2, ended_at = $3, companies_done = $4, companies_failed = $5, reason = $6
      WHERE id = $1`,
    [id, status, now, progress.done, progress.failed, reason ?? null],
  );
}

/** Newest first. */
export async function readRuns(
  store: Store,
  canton: CantonCode,
): Promise<RunRecord[]> {
  const { rows } = await poolOf(store).query(
    'SELECT * FROM runs WHERE canton = $1 ORDER BY id DESC',
    [canton],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    canton: row.canton,
    fullRecheck: row.full_recheck,
    status: row.status,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    companiesToCheck: row.companies_to_check,
    companiesDone: row.companies_done,
    companiesFailed: row.companies_failed,
    reason: row.reason,
  }));
}
