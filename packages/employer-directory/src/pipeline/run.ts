import { performance } from 'node:perf_hooks';
import type { CantonCode } from '../cantons.ts';
import { checkCareerPage, checkCompany } from './check-company.ts';
import { readSources } from './import.ts';
import type { Dependencies } from '../cli/dependencies.ts';
import { dueCompanies, importCompanies } from '../store/companies.ts';
import type { DueCompany } from '../store/companies.ts';
import {
  clearCareerDue,
  saveCareerCheck,
  saveWebsiteCheck,
  storedWebsite,
} from '../store/results.ts';
import {
  finishRun,
  markAbandonedRuns,
  markRegisterRead,
  saveProgress,
  startRun,
} from '../store/runs.ts';
import { lockCanton } from '../store/store.ts';
import type { CantonLock } from '../store/store.ts';
import type { Store } from '../store/store.ts';
import { isAbort } from '../web/crawl-stop.ts';
import { createCrawler } from '../web/crawler.ts';
import type { Crawler } from '../web/crawler.ts';
import { candidatesFor } from '../website/candidates.ts';

/** Companies checked at the same time. */
const CONCURRENCY = 8;

class LockLost extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'LockLost';
  }
}

/** Stops the run before anything is written when the canton's lock is gone. */
function assertHeld(lock: CantonLock): void {
  if (lock.lost !== null) throw new LockLost(lock.lost);
}

interface Tally {
  done: number;
  failed: number;
}

async function checkOne(
  store: Store,
  deps: Dependencies,
  crawler: Crawler,
  lock: CantonLock,
  websites: ReadonlyMap<string, readonly string[]>,
  company: DueCompany,
  signal: AbortSignal,
): Promise<boolean> {
  let failed = false;
  if (company.websiteDue) {
    const candidates = candidatesFor(
      {
        legalName: company.legalName,
        municipalityName: company.municipalityName,
        locality: company.locality,
        uid: company.uid,
      },
      websites,
    );
    const result = await checkCompany(
      {
        registerId: company.registerId,
        uid: company.uid,
        legalName: company.legalName,
        postcode: company.postcode,
      },
      candidates,
      crawler,
      signal,
      async (website) => {
        assertHeld(lock);
        await saveWebsiteCheck(store, company.registerId, website, deps.now());
        if (website.outcome === 'failed') failed = true;
      },
    );
    if (result.career) {
      assertHeld(lock);
      await saveCareerCheck(
        store,
        company.registerId,
        result.career,
        deps.now(),
      );
      if (result.career.outcome === 'failed') failed = true;
    }
  } else if (company.careerDue) {
    const address = await storedWebsite(store, company.registerId);
    assertHeld(lock);
    if (!address) {
      await clearCareerDue(store, company.registerId);
      return false;
    }
    const { career } = await checkCareerPage(address, crawler, signal);
    assertHeld(lock);
    await saveCareerCheck(store, company.registerId, career, deps.now());
    failed = career.outcome === 'failed';
  }
  return failed;
}

/** `run <canton>`: import the register, then check the companies that are due. Resolves to the exit code. */
export async function runCanton(
  store: Store,
  deps: Dependencies,
  canton: CantonCode,
  recheck: boolean,
): Promise<number> {
  const log = (text: string) => deps.stderr(`${canton}: ${text}`);
  const acquired = await lockCanton(store, canton);
  if (!acquired) {
    log('another run of this canton is in progress');
    return 1;
  }
  const lock: CantonLock = acquired;
  const tally: Tally = { done: 0, failed: 0 };
  let toCheck = 0;
  let runId: number | null = null;
  try {
    await markAbandonedRuns(store, canton, deps.now());
    assertHeld(lock);
    runId = await startRun(store, canton, recheck, deps.now());
    const id = runId;
    const interrupted = async () => {
      log(
        `interrupted: ${tally.done} done, ${toCheck - tally.done} left, ${tally.failed} failed. Run again to continue.`,
      );
      await finishRun(store, id, 'interrupted', deps.now(), tally);
      return 130;
    };

    log('reading the register');
    const sources = await readSources(deps, canton);
    assertHeld(lock);
    if ('stopped' in sources) {
      log(`stopped: ${sources.stopped}`);
      await finishRun(store, id, 'failed', deps.now(), tally, sources.stopped);
      return 1;
    }
    const { websites } = sources;
    const counts = await importCompanies(
      store,
      canton,
      sources.companies,
      deps.now(),
      recheck,
    );
    log(
      `${counts.total} companies in the register: ${counts.added} new, ${counts.changed} changed, ${counts.removed} no longer registered, ${counts.inLiquidation} in liquidation`,
    );
    assertHeld(lock);
    const due = await dueCompanies(store, canton);
    toCheck = due.length;
    await markRegisterRead(store, id, deps.now(), toCheck);
    log(`checking ${toCheck} companies`);

    const crawler = createCrawler({
      network: deps.network,
      limits: deps.limits,
    });
    const fatal = new AbortController();
    const signal = AbortSignal.any([deps.signal, fatal.signal, lock.signal]);
    let next = 0;
    let lastLine = -Infinity;
    const progressLine = () => {
      const at = performance.now();
      if (at - lastLine < deps.progressIntervalMs) return;
      lastLine = at;
      log(
        `${tally.done} done, ${toCheck - tally.done} left, ${tally.failed} failed`,
      );
    };
    async function worker() {
      while (!signal.aborted && next < due.length) {
        const company = due[next++];
        try {
          const failed = await checkOne(
            store,
            deps,
            crawler,
            lock,
            websites,
            company,
            signal,
          );
          assertHeld(lock);
          tally.done++;
          if (failed) tally.failed++;
          await saveProgress(store, id, tally.done, tally.failed);
          progressLine();
        } catch (error) {
          if (signal.aborted && isAbort(error)) return;
          fatal.abort();
          throw error;
        }
      }
    }
    const results = await Promise.allSettled(
      Array.from({ length: Math.min(CONCURRENCY, due.length) }, worker),
    );
    const failure = results.find((result) => result.status === 'rejected');
    assertHeld(lock);
    if (failure) throw failure.reason;

    if (deps.signal.aborted && tally.done < toCheck) return await interrupted();
    log(
      `finished: ${tally.done} done, ${toCheck - tally.done} left, ${tally.failed} failed`,
    );
    assertHeld(lock);
    await finishRun(store, id, 'completed', deps.now(), tally);
    return 0;
  } catch (error) {
    if (lock.lost !== null) {
      // The lock is gone: another run may already have started, so nothing is written any more.
      log(`stopped: ${lock.lost}`);
      return 1;
    }
    if (isAbort(error) && deps.signal.aborted && runId !== null) {
      log(
        `interrupted: ${tally.done} done, ${toCheck - tally.done} left, ${tally.failed} failed. Run again to continue.`,
      );
      await finishRun(store, runId, 'interrupted', deps.now(), tally);
      return 130;
    }
    const reason = error instanceof Error ? error.message : String(error);
    log(`stopped: ${reason}`);
    if (runId !== null)
      await finishRun(store, runId, 'failed', deps.now(), tally, reason).catch(
        () => undefined,
      );
    return 1;
  } finally {
    await lock.release();
  }
}
