import { runCanton } from '../pipeline/run.ts';
import { formatSummary } from '../report/summary.ts';
import { openStore } from '../store/store.ts';
import { readSummary } from '../store/summary.ts';
import { parseCommand, USAGE } from './arguments.ts';
import { resolveDependencies } from './dependencies.ts';
import type { Dependencies } from './dependencies.ts';

/** Runs one command line. Resolves to the exit code in cli.md; never calls process.exit. */
export async function main(
  argv: readonly string[],
  given?: Partial<Dependencies>,
): Promise<number> {
  const command = parseCommand(argv);
  const deps = resolveDependencies(given);
  if (command.kind === 'help') {
    deps.stdout(USAGE);
    return 0;
  }
  if (command.kind === 'usage') {
    if (command.toStdout) deps.stdout(USAGE);
    else {
      deps.stderr(command.message ?? 'Invalid command line');
      if (!command.message?.startsWith('Unknown canton')) deps.stderr(USAGE);
    }
    return 2;
  }

  let store;
  try {
    store = await openStore(deps.database);
  } catch (error) {
    deps.stderr(
      `${command.canton}: stopped: database error (${error instanceof Error ? error.message : String(error)})`,
    );
    return 1;
  }
  try {
    if (command.kind === 'run')
      return await runCanton(store, deps, command.canton, command.recheck);
    const summary = await readSummary(store, command.canton);
    if (!summary) {
      deps.stderr(
        `${command.canton}: no results yet; run "run ${command.canton}" first`,
      );
      return 1;
    }
    deps.stdout(formatSummary(summary));
    return 0;
  } catch (error) {
    deps.stderr(
      `${command.canton}: stopped: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  } finally {
    await store.close();
  }
}
