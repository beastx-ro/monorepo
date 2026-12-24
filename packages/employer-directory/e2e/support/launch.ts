import { readFile } from 'node:fs/promises';
import { main, RegisterError, WebsiteDirectoryError } from '../../src/index.ts';
import type { RegisterCompany } from '../../src/index.ts';
import {
  fakeRegister,
  fakeWebsiteDirectory,
} from '../../src/testing/fake-register.ts';
import { fakeWeb } from '../../src/testing/fake-web.ts';
import type { FakeSite } from '../../src/testing/fake-web.ts';
import { limits } from '../../src/testing/fixtures.ts';

interface Scenario {
  companies: RegisterCompany[];
  websites: [string, string[]][];
  sites: Record<string, FakeSite>;
  failure?:
    'unreachable-register' | 'incomplete-register' | 'unreachable-wikidata';
  pauseAtPath?: string;
}

const scenarioFile = process.env['E2E_SCENARIO'];
const database = process.env['EMPLOYER_DIRECTORY_DATABASE'];
if (!scenarioFile || !database?.startsWith('employer_directory_test_')) {
  throw new Error('Expected a local scenario and a test database');
}

const scenario = JSON.parse(await readFile(scenarioFile, 'utf8')) as Scenario;
const register = fakeRegister(scenario.companies);
const directory = fakeWebsiteDirectory(new Map(scenario.websites));
if (scenario.failure === 'unreachable-register') {
  register.state.error = new RegisterError('unreachable', 'fixture offline');
}
if (scenario.failure === 'incomplete-register') {
  register.state.error = new RegisterError('incomplete', 'fixture incomplete', {
    expected: 2,
    received: 1,
  });
}
if (scenario.failure === 'unreachable-wikidata') {
  directory.state.error = new WebsiteDirectoryError('fixture offline');
}

const web = fakeWeb(scenario.sites, ({ url }) => {
  if (url.pathname === scenario.pauseAtPath) process.send?.('paused');
});
const controller = new AbortController();
const stop = () => controller.abort();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
try {
  process.exitCode = await main(process.argv.slice(2), {
    database,
    register: register.source,
    websiteDirectory: directory.source,
    network: web.network,
    limits: {
      ...limits,
      pageTimeoutMs: scenario.pauseAtPath ? 30_000 : limits.pageTimeoutMs,
    },
    progressIntervalMs: 0,
    signal: controller.signal,
    now: () => new Date('2026-12-24T12:00:00Z'),
    stdout: (line) =>
      process.stdout.write(line.endsWith('\n') ? line : line + '\n'),
    stderr: (line) =>
      process.stderr.write(line.endsWith('\n') ? line : line + '\n'),
  });
  if (web.unknownHosts.length)
    throw new Error(`Unknown fake web hosts: ${web.unknownHosts.join(', ')}`);
} finally {
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
  process.disconnect?.();
}
