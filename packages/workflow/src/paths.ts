import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { Git } from './git.ts';

const STEERING_FILES = [
  'AGENTS.md',
  'AGENTS.override.md',
  'CLAUDE.md',
  'CLAUDE.local.md',
  '.mcp.json',
];
const STEERING_FOLDERS = ['.agents', '.claude', '.codex', '.specify'];
/** Installed or built, so not worth reading. */
const SKIPPED = new Set([
  '.git',
  '.nx',
  '.pnpm-store',
  'coverage',
  'dist',
  'node_modules',
  'out-tsc',
  'test-output',
]);

export const FEATURE_POINTER = '.specify/feature.json';

/** Whether a file checks or steers the agents, wherever in the repository it is. */
export function isSteering(path: string): boolean {
  if (path === FEATURE_POINTER) return false;
  const parts = path.split('/');
  return (
    STEERING_FILES.includes(parts.at(-1) ?? '') ||
    parts.some((part) => STEERING_FOLDERS.includes(part)) ||
    path === 'tools/verify.sh' ||
    path.startsWith('.github/') ||
    path.startsWith('packages/workflow/')
  );
}

const verifyScript = (packageJson: string | undefined): unknown => {
  try {
    return JSON.parse(packageJson ?? '{}').scripts?.verify;
  } catch {
    return undefined;
  }
};

function committed(git: Git, revision: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const entry of git.list(['ls-tree', '-r', '-z', revision])) {
    const [meta = '', path = ''] = entry.split('\t');
    const [mode, , object = ''] = meta.split(' ');
    if (isSteering(path) && !path.split('/').some((part) => SKIPPED.has(part)))
      files.set(path, mode === '120000' ? `link ${object}` : object);
  }
  return files;
}

function onDisk(root: string): Map<string, string> {
  const files = new Map<string, string>();
  const object = (content: Buffer) =>
    createHash('sha1')
      .update(`blob ${content.length}\0`)
      .update(content)
      .digest('hex');
  const walk = (folder: string) => {
    for (const entry of readdirSync(join(root, folder), {
      withFileTypes: true,
    })) {
      if (SKIPPED.has(entry.name)) continue;
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path);
      else if (!isSteering(path)) continue;
      else if (entry.isSymbolicLink())
        files.set(
          path,
          `link ${object(Buffer.from(readlinkSync(join(root, path))))}`,
        );
      else if (entry.isFile())
        files.set(path, object(readFileSync(join(root, path))));
      else files.set(path, 'special file');
    }
  };
  walk('');
  return files;
}

/**
 * Files that check or steer the agents and differ from the commit the branch started from, either committed or on disk.
 * Reads the disk itself, so ignored files such as `.claude/settings.local.json` count too.
 */
export function steeringChanges(git: Git, base: string): string[] {
  const expected = committed(git, base);
  const changed = new Set<string>();
  for (const actual of [committed(git, 'HEAD'), onDisk(git.cwd)]) {
    for (const path of new Set([...expected.keys(), ...actual.keys()]))
      if (expected.get(path) !== actual.get(path)) changed.add(path);
  }
  let packageJson: string | undefined;
  try {
    packageJson = readFileSync(join(git.cwd, 'package.json'), 'utf8');
  } catch {
    packageJson = undefined;
  }
  const verify = verifyScript(git.show(base, 'package.json'));
  if (
    verify !== verifyScript(git.show('HEAD', 'package.json')) ||
    verify !== verifyScript(packageJson)
  )
    changed.add('package.json (the verify script)');
  return [...changed].sort();
}

export const isRegularFile = (path: string) =>
  lstatSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

const isIgnoreFile = (path: string) =>
  /(^|\/)(\.[\w-]*ignore|eslint\.config\.\w+|\.eslintrc[\w.]*)$/.test(path);
const isSharedConfig = (path: string) =>
  !path.includes('/') &&
  /\.(json|ya?ml|[cm]?[jt]s)$|^\.(npmrc|nvmrc|editorconfig|prettierrc)$/.test(
    path,
  );
const isTestConfig = (path: string) =>
  /(setup|mock|fixture)|(^|\/)((vite|vitest|playwright|jest|swc)[\w.]*|tsconfig[\w.]*|project\.json|package\.json|\.env[\w.]*)$/i.test(
    path,
  );

/** Changed files a person should look at, with the reason. */
export function notable(
  git: Git,
  from: string,
  to: string,
  sinceTests: boolean,
): string[] {
  return git.changed(from, to).flatMap((path) => {
    const reasons = [
      isIgnoreFile(path) && 'ignore file or lint settings',
      isSharedConfig(path) && 'shared configuration',
      sinceTests && isTestConfig(path) && 'can change how the tests run',
    ].filter(Boolean);
    return reasons.length > 0 ? [`${path}: ${reasons.join(', ')}`] : [];
  });
}
