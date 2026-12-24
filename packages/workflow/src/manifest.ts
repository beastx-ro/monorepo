import { posix } from 'node:path';
import { fail } from './errors.ts';

/** What the tests role wrote: files the implementer may not change, and the stubs it replaces. */
export interface Manifest {
  acceptance: string[];
  setup: string[];
  stubs: string[];
}

const KEYS = ['acceptance', 'setup', 'stubs'] as const;

/** Reads the last fenced JSON block of a tests report that has an `acceptance` list. */
export function parseManifest(report: string): Manifest {
  const blocks = [...report.matchAll(/^\s*```json\s*\n([\s\S]*?)^\s*```/gm)];
  for (const block of blocks.reverse()) {
    let value: Record<string, unknown>;
    try {
      value = JSON.parse(block[1] ?? '');
    } catch {
      continue;
    }
    if (typeof value !== 'object' || value === null || !('acceptance' in value))
      continue;
    const lists = KEYS.map((key) => {
      const list = value[key];
      if (
        !Array.isArray(list) ||
        !list.every((path) => typeof path === 'string')
      )
        return fail(`the report's "${key}" isn't a list of paths`);
      return [...new Set(list.map((path: string) => checkedPath(path)))].sort();
    });
    const [acceptance = [], setup = [], stubs = []] = lists;
    const frozen = new Set([...acceptance, ...setup]);
    const both = stubs.filter((path) => frozen.has(path));
    if (both.length > 0)
      fail(`listed both as a stub and as a test: ${both.join(', ')}`);
    return { acceptance, setup, stubs };
  }
  return fail(
    'the report has no ```json block with the lists "acceptance", "setup" and "stubs"',
  );
}

function checkedPath(path: string): string {
  const clean = posix.normalize(path);
  if (clean.startsWith('..') || posix.isAbsolute(clean) || clean === '.')
    fail(`not a path inside the worktree: ${path}`);
  return clean;
}
