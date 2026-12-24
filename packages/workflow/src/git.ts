import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fail } from './errors.ts';

interface GitOptions {
  input?: string;
  env?: Record<string, string>;
}

/** Git variables a hook or another tool may have set, which would point git at another repository or index. */
const GIT_VARIABLES = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_OBJECT_DIRECTORY',
  'GIT_PREFIX',
];

/** Runs git in one folder. Hooks are off, so that nothing an agent left in `.git/hooks` runs here. */
export class Git {
  readonly cwd: string;

  constructor(cwd: string) {
    this.cwd = cwd;
  }

  private spawn(args: string[], options: GitOptions) {
    const env: NodeJS.ProcessEnv = { ...process.env, ...options.env };
    for (const name of GIT_VARIABLES)
      if (!options.env?.[name]) delete env[name];
    const result = spawnSync(
      'git',
      ['-c', 'core.hooksPath=/dev/null', '-c', 'core.quotePath=false', ...args],
      {
        cwd: this.cwd,
        env,
        input: options.input ?? '',
        encoding: 'utf8',
        maxBuffer: 1024 ** 3,
      },
    );
    if (result.error) throw result.error;
    return result;
  }

  /** Output without the final newline. Fails if git does, so a broken check can't pass as an empty one. */
  run(args: string[], options: GitOptions = {}): string {
    const result = this.spawn(args, options);
    if (result.status !== 0) {
      fail(
        `git ${args.join(' ')} failed in ${this.cwd}:\n${(result.stderr || result.stdout).trim()}`,
      );
    }
    return result.stdout.replace(/\n$/, '');
  }

  /** Items of a `-z` listing. */
  list(args: string[], options: GitOptions = {}): string[] {
    return this.run(args, options).split('\0').filter(Boolean);
  }

  ok(args: string[], options: GitOptions = {}): boolean {
    return this.spawn(args, options).status === 0;
  }

  commitOf(revision: string): string {
    return this.run(['rev-parse', '--verify', `${revision}^{commit}`]);
  }

  treeOf(revision: string): string {
    return this.run(['rev-parse', '--verify', `${revision}^{tree}`]);
  }

  /** The branch that is checked out, or undefined while HEAD is detached, as during a rebase. */
  branch(): string | undefined {
    return this.run(['branch', '--show-current']) || undefined;
  }

  /** Contents of a file in a tree or commit, or undefined if it isn't there. */
  show(tree: string, path: string): string | undefined {
    return this.blob(tree, path) === undefined
      ? undefined
      : this.spawn(['cat-file', 'blob', `${tree}:${path}`], {}).stdout;
  }

  /** The object a path has in a tree or commit, or undefined if it isn't there. */
  blob(tree: string, path: string): string | undefined {
    const [entry] = this.list([
      'ls-tree',
      '-z',
      tree,
      '--',
      `:(literal,top)${path}`,
    ]);
    return entry?.split(/[ \t]/)[2];
  }

  /** Paths that differ between two trees or commits. */
  changed(from: string, to: string, ...options: string[]): string[] {
    return this.list([
      'diff-tree',
      '-r',
      '-z',
      '--name-only',
      '--no-renames',
      ...options,
      from,
      to,
    ]);
  }

  /** Writes every tracked and untracked file that isn't ignored to a tree, without touching the index. */
  snapshot(): string {
    const folder = mkdtempSync(join(tmpdir(), 'workflow-index-'));
    const env = { GIT_INDEX_FILE: join(folder, 'index') };
    try {
      this.run(['read-tree', 'HEAD'], { env });
      this.run(['add', '-A', '--', ':/'], { env });
      return this.run(['write-tree'], { env });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
}
