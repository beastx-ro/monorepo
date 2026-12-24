import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openStore, readRuns } from '../src/index.ts';
import { deferred } from '../src/testing/deferred.ts';
import { testDatabase } from '../src/testing/test-database.ts';

const db = testDatabase();
test.beforeEach(() => db.drop());
test.afterAll(() => db.drop());

function launch(args: string[], scenario?: string) {
  const entry = new URL(
    scenario ? './support/launch.ts' : '../src/bin.ts',
    import.meta.url,
  );
  const child = spawn(process.execPath, [fileURLToPath(entry), ...args], {
    env: {
      ...process.env,
      EMPLOYER_DIRECTORY_DATABASE: db.name,
      E2E_SCENARIO: scenario
        ? fileURLToPath(
            new URL(`./support/scenarios/${scenario}.json`, import.meta.url),
          )
        : undefined,
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let stdout = '';
  let stderr = '';
  if (!child.stdout || !child.stderr)
    throw new Error('Expected piped CLI output');
  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  const paused = deferred();
  child.on('message', (message) => {
    if (message === 'paused') paused.resolve();
  });
  const result = new Promise<{
    code: number | null;
    stdout: string;
    stderr: string;
  }>((resolve, reject) => {
    const timeout = setTimeout(() => child.kill('SIGKILL'), 40_000);
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      resolve({ code, stdout, stderr });
    });
  });
  return {
    result,
    waitForPause: () =>
      Promise.race([
        paused.promise,
        result.then((exit) => {
          throw new Error(
            `CLI exited before reaching the paused career request (code ${exit.code}): ${exit.stderr}`,
          );
        }),
      ]),
    interrupt: () => child.kill('SIGINT'),
    async cleanup() {
      if (child.exitCode === null && child.signalCode === null)
        child.kill('SIGKILL');
      await result;
    },
  };
}

test('Edge: real command prints help and usage without creating a database', async () => {
  const help = await launch(['--help']).result;
  expect(help.code, help.stderr).toBe(0);
  expect(help.stdout).toMatch(/usage/i);
  expect(help.stdout).toContain('run');
  expect(help.stdout).toContain('summary');
  const missing = await launch([]).result;
  expect(missing.code, missing.stderr).toBe(2);
  expect(missing.stdout).toMatch(/usage/i);
  expect(await db.exists()).toBe(false);
});

test('Edge: real command rejects an unknown canton and lists valid codes', async () => {
  const result = await launch(['run', 'XY']).result;
  expect(result.code, result.stderr).toBe(2);
  expect(result.stderr.trim()).toBe(
    'Unknown canton "XY". Valid cantons: AG, AI, AR, BE, BL, BS, FR, GE, GL, GR, JU, LU, NE, NW, OW, SG, SH, SO, SZ, TG, TI, UR, VD, VS, ZG, ZH',
  );
  expect(await db.exists()).toBe(false);
});

test('US1/AC1 and US3/AC1: run prints progress and the real summary reports stored coverage', async () => {
  const result = await launch(['run', 'sh'], 'success').result;
  expect(result.code, result.stderr).toBe(0);
  expect(result.stdout).toBe('');
  expect(result.stderr.trim().split('\n')).toEqual([
    'SH: reading the register',
    'SH: 1 companies in the register: 1 new, 0 changed, 0 no longer registered, 0 in liquidation',
    'SH: checking 1 companies',
    'SH: 1 done, 0 left, 0 failed',
    'SH: finished: 1 done, 0 left, 0 failed',
  ]);
  const summary = await launch(['summary', 'sh']).result;
  expect(summary.code, summary.stderr).toBe(0);
  expect(summary.stdout).toContain('Canton SH (Schaffhausen)');
  expect(summary.stdout).toContain(
    'Source: Swiss commercial register (Zefix), linked data from lindas.admin.ch, read 2026-12-24',
  );
  expect(summary.stdout).toContain('Companies: 1\n');
  expect(summary.stdout).toContain('Verified website: 1 (100.0%)');
  expect(summary.stdout).toContain('Career page: 1 (100.0%)');
  expect(summary.stdout).toContain(
    'Career page, platform not recognised: 1 (100.0%)',
  );
});

for (const [scenario, error] of [
  ['unreachable-register', 'register unreachable (fixture offline)'],
  ['incomplete-register', 'register list incomplete (1 of 2 companies)'],
  ['unreachable-wikidata', 'Wikidata unreachable (fixture offline)'],
]) {
  test(`Edge: child run exits 1 for ${scenario}`, async () => {
    const result = await launch(['run', 'SH'], scenario).result;
    expect(result.code, result.stderr).toBe(1);
    expect(result.stderr).toContain('SH: stopped: ' + error);
  });
}

test('US3/AC1: real summary exits 1 for a canton that never ran', async () => {
  const result = await launch(['summary', 'sh']).result;
  expect(result.code, result.stderr).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr.trim()).toBe('SH: no results yet; run "run SH" first');
});

test('US4/AC1: Ctrl-C exits 130 and a resumed child completes the pending career check', async () => {
  const running = launch(['run', 'SH'], 'paused');
  try {
    await running.waitForPause();
    expect(running.interrupt()).toBe(true);
    const interrupted = await running.result;
    expect(interrupted.code, interrupted.stderr).toBe(130);
    expect(interrupted.stderr).toContain(
      'SH: interrupted: 0 done, 1 left, 0 failed. Run again to continue.',
    );
    const before = await launch(['summary', 'SH']).result;
    expect(before.code, before.stderr).toBe(0);
    expect(before.stdout).toContain('Verified website: 1 (100.0%)');
    expect(before.stdout).toContain('Not yet checked: 1');
    const resumed = await launch(['run', 'SH'], 'success').result;
    expect(resumed.code, resumed.stderr).toBe(0);
    expect(resumed.stderr).toContain('SH: finished: 1 done, 0 left, 0 failed');
    const after = await launch(['summary', 'SH']).result;
    expect(after.code, after.stderr).toBe(0);
    expect(after.stdout).toContain('Career page: 1 (100.0%)');
  } finally {
    await running.cleanup();
  }
});

test('US4/AC3: --recheck replaces a previous result when its website disappears', async () => {
  const initial = await launch(['run', 'SH'], 'success').result;
  expect(initial.code, initial.stderr).toBe(0);
  const rechecked = await launch(['run', 'SH', '--recheck'], 'missing').result;
  expect(rechecked.code, rechecked.stderr).toBe(0);
  expect(rechecked.stderr).toContain('SH: checking 1 companies');
  const summary = await launch(['summary', 'SH']).result;
  expect(summary.code, summary.stderr).toBe(0);
  expect(summary.stdout).toContain('Verified website: 0 (0.0%)');
  expect(summary.stdout).toContain('No website found: 1 (100.0%)');
  expect(summary.stdout).toContain('Career page: 0 (0.0%)');
});

for (const canton of ['SH', 'ZH']) {
  test(`Edge: a second child for ${canton} is refused while an SH run is active`, async () => {
    const running = launch(['run', 'SH'], 'paused');
    try {
      await running.waitForPause();
      const refused = await launch(['run', canton], 'success').result;
      expect(refused.code, refused.stderr).toBe(1);
      expect(refused.stdout).toBe('');
      expect(refused.stderr.trim()).toBe(
        `${canton}: another run is in progress`,
      );
      expect(running.interrupt()).toBe(true);
      const interrupted = await running.result;
      expect(interrupted.code, interrupted.stderr).toBe(130);
    } finally {
      await running.cleanup();
    }
  });
}

test('Edge: a ZH child marks the run left by a killed SH child interrupted', async () => {
  const running = launch(['run', 'SH'], 'paused');
  try {
    await running.waitForPause();
  } finally {
    await running.cleanup();
  }
  expect((await running.result).code).toBeNull();

  const store = await openStore(db.name);
  try {
    expect(await readRuns(store, 'SH')).toMatchObject([
      { status: 'running', endedAt: null },
    ]);
    const next = await launch(['run', 'ZH'], 'success').result;
    expect(next.code, next.stderr).toBe(0);
    expect(await readRuns(store, 'SH')).toMatchObject([
      { status: 'interrupted', endedAt: expect.any(Date) },
    ]);
    expect(await readRuns(store, 'ZH')).toMatchObject([
      { status: 'completed' },
    ]);
  } finally {
    await store.close();
  }
});
