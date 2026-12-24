import { parseArgs } from 'node:util';
import { CANTONS, parseCanton } from '../cantons.ts';
import type { CantonCode } from '../cantons.ts';

export type Command =
  | { kind: 'help' }
  | { kind: 'usage'; message: string | null; toStdout: boolean }
  | { kind: 'run'; canton: CantonCode; recheck: boolean }
  | { kind: 'summary'; canton: CantonCode };

export const USAGE = `Usage: employer-directory <command> [options]

Commands:
  run <canton> [--recheck]  Import the canton's companies from the commercial register and check
                            their websites and career pages. --recheck checks every company again.
  summary <canton>          Print how much of the canton is covered.

Options:
  --help                    Show this help.

The canton is a two-letter code such as SH, in any case.
The database is named in EMPLOYER_DIRECTORY_DATABASE (default: employer_directory).`;

function error(message: string): Command {
  return { kind: 'usage', message, toStdout: false };
}

/** Reads the command line without touching the database or the network. */
export function parseCommand(argv: readonly string[]): Command {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        help: { type: 'boolean' },
        recheck: { type: 'boolean' },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (cause) {
    return error(cause instanceof Error ? cause.message : String(cause));
  }
  if (parsed.values.help) return { kind: 'help' };
  const [command, canton, ...rest] = parsed.positionals;
  if (!command) return { kind: 'usage', message: null, toStdout: true };
  if (command !== 'run' && command !== 'summary')
    return error(`Unknown command "${command}"`);
  if (!canton) return error(`Missing canton for "${command}"`);
  if (rest.length) return error(`Unexpected argument "${rest[0]}"`);
  if (command === 'summary' && parsed.values.recheck)
    return error('--recheck only applies to "run"');
  const code = parseCanton(canton);
  if (!code)
    return {
      kind: 'usage',
      message: `Unknown canton "${canton}". Valid cantons: ${CANTONS.map(({ code }) => code).join(', ')}`,
      toStdout: false,
    };
  return command === 'run'
    ? { kind: 'run', canton: code, recheck: parsed.values.recheck === true }
    : { kind: 'summary', canton: code };
}
