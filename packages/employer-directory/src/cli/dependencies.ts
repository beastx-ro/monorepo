import type { CrawlLimits, Network } from '../web/network.ts';
import { DEFAULT_LIMITS } from '../web/network.ts';
import { createNodeNetwork } from '../web/node-network.ts';
import { createLindasRegister } from '../register/lindas.ts';
import type { RegisterSource } from '../register/register.ts';
import { httpSparqlTransport } from '../sparql.ts';
import { createWikidataDirectory } from '../wikidata/wikidata.ts';
import type { WebsiteDirectory } from '../wikidata/wikidata.ts';

export interface Dependencies {
  /** Postgres database name. Default: EMPLOYER_DIRECTORY_DATABASE, else 'employer_directory'. */
  database: string;
  register: RegisterSource;
  websiteDirectory: WebsiteDirectory;
  network: Network;
  limits: CrawlLimits;
  /** Minimum time between progress lines. Default 5000. Tests pass 0 to get a line after every company. */
  progressIntervalMs: number;
  now: () => Date;
  /** Aborting it interrupts a run (exit code 130). Default: aborted on SIGINT or SIGTERM. */
  signal: AbortSignal;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export const DEFAULT_DATABASE = 'employer_directory';

const KEYS: readonly (keyof Dependencies)[] = [
  'database',
  'register',
  'websiteDirectory',
  'network',
  'limits',
  'progressIntervalMs',
  'now',
  'signal',
  'stdout',
  'stderr',
];

function line(write: (text: string) => unknown) {
  return (text: string) => {
    write(text.endsWith('\n') ? text : `${text}\n`);
  };
}

/** The real register, Wikidata, network, limits, clock, signals and process streams. Used by src/bin.ts. */
export function productionDependencies(
  env: NodeJS.ProcessEnv = process.env,
): Dependencies {
  const controller = new AbortController();
  const stop = () => controller.abort();
  // The first signal interrupts the run; a second one ends the process as usual.
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const transport = httpSparqlTransport();
  return {
    database: env['EMPLOYER_DIRECTORY_DATABASE'] || DEFAULT_DATABASE,
    register: createLindasRegister({ transport }),
    websiteDirectory: createWikidataDirectory({ transport }),
    network: createNodeNetwork(),
    limits: DEFAULT_LIMITS,
    progressIntervalMs: 5000,
    now: () => new Date(),
    signal: controller.signal,
    stdout: line((text) => process.stdout.write(text)),
    stderr: line((text) => process.stderr.write(text)),
  };
}

/** The given dependencies, with the production ones for anything left out. */
export function resolveDependencies(
  given: Partial<Dependencies> = {},
): Dependencies {
  if (KEYS.every((key) => given[key] !== undefined))
    return given as Dependencies;
  const defined = Object.fromEntries(
    Object.entries(given).filter(([, value]) => value !== undefined),
  );
  return { ...productionDependencies(), ...defined };
}
