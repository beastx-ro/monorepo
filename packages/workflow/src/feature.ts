import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fail } from './errors.ts';
import { Git } from './git.ts';
import { FEATURE_POINTER, isRegularFile, steeringChanges } from './paths.ts';
import { processIdentity, runIsolated } from './process.ts';
import type { Repository, Run, Snapshot, State } from './state.ts';
import { normalizeTicks } from './tasks.ts';

const GRACE_MS = 10_000;

/** One feature's worktree together with its recorded state. */
export class Feature {
  readonly repository: Repository;
  readonly state: State;
  readonly git: Git;

  constructor(repository: Repository, state: State) {
    this.repository = repository;
    this.state = state;
    this.git = new Git(state.worktree);
  }

  get name() {
    return this.state.feature;
  }
  get number() {
    return this.name.split('-')[0] ?? '';
  }
  get folder() {
    return `specs/${this.name}`;
  }
  get tasksFile() {
    return `${this.folder}/tasks.md`;
  }
  isDocument = (path: string) => path.startsWith(`${this.folder}/`);

  save() {
    this.repository.save(this.state);
  }

  head() {
    return this.git.commitOf('HEAD');
  }

  /** Files that differ from HEAD, tracked or not. */
  uncommitted(): string[] {
    return this.git.changed('HEAD', this.git.snapshot());
  }

  run(number: number): Run {
    return (
      this.state.runs.find((run) => run.number === number) ??
      fail(`run ${number} isn't recorded`)
    );
  }

  note(kind: string, text: string) {
    this.state.notes.push({ kind, text });
  }

  agentIsRunning(): boolean {
    const identity = this.state.pending?.process;
    return (
      identity !== undefined &&
      processIdentity(Number(identity.split(':')[0])) === identity
    );
  }

  /** What must hold whenever nothing is under way. Returns the first thing that doesn't. */
  problem(dirty: 'nowhere' | 'documents'): string | undefined {
    const { state, git } = this;
    if (!existsSync(state.worktree))
      return `the worktree ${state.worktree} is gone: run "sync" to create it again`;
    if (state.pending) {
      const { role, outcome } = this.run(state.pending.run);
      if (this.agentIsRunning())
        return `run ${state.pending.run} (${role}) is still running`;
      return `run ${state.pending.run} (${role}) is ${outcome === 'running' ? 'interrupted' : outcome}: "accept" or "reject" it first`;
    }
    if (state.rebase) return 'a rebase was interrupted: run "sync"';
    if (git.branch() !== this.name)
      return `the worktree isn't on the branch ${this.name}`;
    if (this.head() !== state.last)
      return [
        `the branch isn't where this script left it (${state.last.slice(0, 7)}). Someone else changed it:`,
        git.run([
          'log',
          '--stat',
          '--format=%h %an: %s',
          `${state.last}..HEAD`,
        ]),
        'Show the user these commits. If they want to keep them, run "trust".',
      ].join('\n');
    const steering = steeringChanges(git, state.base);
    if (steering.length > 0)
      return `files that check or steer the agents were changed:\n${steering.join('\n')}`;
    const outside = this.uncommitted().filter(
      (path) => dirty === 'nowhere' || !this.isDocument(path),
    );
    if (outside.length > 0)
      return `there are uncommitted changes:\n${outside.join('\n')}`;
    return undefined;
  }

  require(dirty: 'nowhere' | 'documents') {
    const problem = this.problem(dirty);
    if (problem) fail(problem);
  }

  /** Points Spec Kit's scripts at this feature, with a regular file even if a link was put in its place. */
  writePointer() {
    const file = join(this.state.worktree, FEATURE_POINTER);
    if (existsSync(file) && !isRegularFile(file))
      rmSync(file, { recursive: true });
    else rmSync(file, { force: true });
    writeFileSync(
      file,
      `${JSON.stringify({ feature_directory: this.folder })}\n`,
    );
  }

  snapshot(): Snapshot {
    return { head: this.head(), tree: this.git.snapshot() };
  }

  /** Keeps everything in the worktree, commits included, under a ref of its own, and returns the ref. */
  saveAttempt(why: string): string {
    const commit = this.git.run([
      'commit-tree',
      this.git.snapshot(),
      '-p',
      'HEAD',
      '-m',
      `${this.name}: ${why}`,
    ]);
    this.state.attempts += 1;
    const ref = this.repository.ref(
      this.name,
      `attempts/${this.state.attempts}`,
    );
    this.git.run(['update-ref', ref, commit]);
    this.save();
    return ref;
  }

  /** Puts the branch and the worktree back as they were, after saving what is there. Ignored files stay. */
  restore(to: Snapshot, why: string): string | undefined {
    const { git } = this;
    const now = this.snapshot();
    if (
      now.head === to.head &&
      now.tree === to.tree &&
      git.branch() === this.name
    )
      return undefined;
    const ref = this.saveAttempt(why);
    for (const operation of ['rebase', 'merge', 'cherry-pick', 'revert'])
      git.ok([operation, '--quit']);
    git.run(['symbolic-ref', 'HEAD', `refs/heads/${this.name}`]);
    git.run(['update-ref', `refs/heads/${this.name}`, to.head]);
    // With everything in the index, this also removes the files that were untracked.
    git.run(['read-tree', '--reset', now.tree]);
    git.run(['read-tree', '--reset', '-u', to.tree]);
    git.run(['reset', '-q']);
    return ref;
  }

  /** Commits everything in the worktree, if there is anything, and moves the branch's recorded position. */
  commitAll(message: string): string {
    const file = join(this.state.worktree, this.tasksFile);
    if (isRegularFile(file)) {
      const text = readFileSync(file, 'utf8');
      if (normalizeTicks(text) !== text)
        writeFileSync(file, normalizeTicks(text));
    }
    this.git.run(['add', '-A', '--', ':/']);
    if (!this.git.ok(['diff', '--cached', '--quiet', 'HEAD']))
      this.git.run(['commit', '-q', '-F', '-'], { input: message });
    this.state.last = this.head();
    return this.state.last;
  }

  /** Runs a pnpm command in the worktree as the agents would. Returns why it failed and where its output is. */
  async pnpm(name: string, args: string[], timeoutMs = 10 * 60_000) {
    const logs = join(this.repository.featureFolder(this.name), 'logs');
    mkdirSync(logs, { recursive: true });
    const log = join(logs, `${name}.log`);
    const result = await runIsolated(this.git, ['pnpm', ...args], {
      stdout: log,
      stderr: log,
      timeoutMs,
      killGraceMs: GRACE_MS,
    });
    return { ...result, log };
  }

  async format(files: string[]) {
    // Nx skips a folder without a word, so it gets every file, and only those that still exist.
    const present = files.filter((path) =>
      isRegularFile(join(this.state.worktree, path)),
    );
    if (present.length === 0) return;
    const { failure, log } = await this.pnpm('format', [
      'nx',
      'format:write',
      `--files=${present.join(',')}`,
    ]);
    if (failure) fail(`formatting ${failure}; its output is in ${log}`);
  }

  async install() {
    const { failure, log } = await this.pnpm('install', [
      'install',
      '--frozen-lockfile',
    ]);
    if (failure) fail(`"pnpm install" ${failure}; its output is in ${log}`);
  }

  /** The files in a list whose object in a tree isn't the recorded one. */
  differing(tree: string, objects: Record<string, string>): string[] {
    return Object.entries(objects)
      .filter(([path, object]) => this.git.blob(tree, path) !== object)
      .map(([path]) => path);
  }

  objects(tree: string, paths: string[]): Record<string, string> {
    return Object.fromEntries(
      paths.flatMap((path) => {
        const object = this.git.blob(tree, path);
        return object ? [[path, object]] : [];
      }),
    );
  }
}
