import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import type { Agent, Role } from './config.ts';
import { fail } from './errors.ts';
import { Git } from './git.ts';
import type { Manifest } from './manifest.ts';

export const STEPS = [
  'spec',
  'clarify',
  'plan',
  'tasks-draft',
  'tasks',
] as const;
export type Step = (typeof STEPS)[number];

/** A commit and the contents of the worktree, which may hold more than the commit. */
export interface Snapshot {
  head: string;
  tree: string;
}

export interface Run {
  number: number;
  role: Role;
  agent: Agent;
  model: string;
  effort: string;
  seconds: number;
  /** The commit it worked on. */
  head: string;
  outcome: 'running' | 'accepted' | 'waiting' | 'failed' | 'rejected';
  reason?: string;
  /** The commit that holds what it wrote. */
  commit?: string;
}

/** A role's result that isn't part of the branch yet. */
export interface Pending {
  run: number;
  before: Snapshot;
  /** Contents of the worktree when it ended. Missing if the script was interrupted. */
  after?: string;
  /** The agent finished properly. */
  finished?: boolean;
  /** The agent's process, to see whether it is still running. */
  process?: string;
  /** Existing test files it was allowed to change. */
  fix?: string[];
  manifest?: Manifest;
}

export interface State {
  version: 1;
  feature: string;
  worktree: string;
  /** The commit of origin/master the branch starts from. */
  base: string;
  /** The commit the branch must be at: moved only by this script. */
  last: string;
  steps: Step[];
  approved?: string;
  tests?: {
    commit: string;
    manifest: Manifest;
    /** Object of every acceptance test and test setup file, and of every stub when it was written. */
    frozen: Record<string, string>;
    stubs: Record<string, string>;
  };
  verified?: string;
  converged?: string;
  reviewed?: string;
  pending?: Pending;
  rebase?: { from: string; onto: string };
  runs: Run[];
  notes: { kind: string; text: string }[];
  attempts: number;
}

/** A repository's features, whichever of its worktrees the script runs in. */
export class Repository {
  readonly git: Git;
  readonly main: string;
  readonly folder: string;

  constructor(cwd: string) {
    const common = new Git(cwd).run([
      'rev-parse',
      '--path-format=absolute',
      '--git-common-dir',
    ]);
    this.main = dirname(common);
    this.git = new Git(this.main);
    this.folder = join(common, 'speckit');
  }

  features(): string[] {
    if (!existsSync(this.folder)) return [];
    return readdirSync(this.folder)
      .filter((name) => existsSync(join(this.folder, name, 'state.json')))
      .sort();
  }

  /** Finds a feature by its number or full name. */
  find(feature: string): string {
    const matches = this.features().filter(
      (name) =>
        name === feature ||
        (/^\d+$/.test(feature) &&
          Number(name.split('-')[0]) === Number(feature)),
    );
    if (matches.length !== 1)
      fail(
        `${matches.length === 0 ? 'no' : 'more than one'} feature ${feature} on this machine: /spec creates them`,
      );
    return matches[0] as string;
  }

  featureFolder = (feature: string) => join(this.folder, feature);
  stateFile = (feature: string) =>
    join(this.featureFolder(feature), 'state.json');
  ref = (feature: string, name: string) => `refs/speckit/${feature}/${name}`;

  load(feature: string): State {
    const state = JSON.parse(readFileSync(this.stateFile(feature), 'utf8'));
    if (state.version !== 1)
      fail(`${this.stateFile(feature)} has an unknown version`);
    return state;
  }

  /** Saves the state in one step, and keeps the commits it names from being garbage collected. */
  save(state: State): void {
    const { feature } = state;
    const commits = {
      last: state.last,
      approved: state.approved,
      tests: state.tests?.commit,
      'rebase-from': state.rebase?.from,
    };
    for (const [name, commit] of Object.entries(commits)) {
      const ref = this.ref(feature, name);
      if (commit) this.git.run(['update-ref', ref, commit]);
      else if (this.git.ok(['show-ref', '--verify', '--quiet', ref]))
        this.git.run(['update-ref', '-d', ref]);
    }
    mkdirSync(this.featureFolder(feature), { recursive: true });
    const file = this.stateFile(feature);
    writeFileSync(`${file}.new`, `${JSON.stringify(state, null, 2)}\n`);
    renameSync(`${file}.new`, file);
  }

  forget(feature: string): void {
    const refs = this.git.run([
      'for-each-ref',
      '--format=delete %(refname)',
      `refs/speckit/${feature}/`,
    ]);
    if (refs) this.git.run(['update-ref', '--stdin'], { input: `${refs}\n` });
    rmSync(this.featureFolder(feature), { recursive: true, force: true });
  }

  /**
   * Runs an action while no other run of this script holds the same lock. The lock is a Linux abstract socket, which
   * the kernel frees when the process ends, however it ends.
   */
  async locked<T>(
    name: string,
    waitMs: number,
    action: () => Promise<T> | T,
  ): Promise<T> {
    const id = createHash('sha256')
      .update(`${this.folder}\0${name}`)
      .digest('hex');
    const deadline = Date.now() + waitMs;
    for (;;) {
      const server = createServer();
      const held = await new Promise<boolean>((resolve, reject) => {
        server.once('error', (error: NodeJS.ErrnoException) =>
          error.code === 'EADDRINUSE' ? resolve(false) : reject(error),
        );
        server.listen(`\0speckit-${id}`, () => resolve(true));
      });
      if (held) {
        try {
          return await action();
        } finally {
          await new Promise((resolve) => server.close(resolve));
        }
      }
      if (Date.now() >= deadline)
        fail(`another command is still working on ${name}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}
