import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { State } from '../state.ts';

const CLI = join(import.meta.dirname, '..', 'cli.ts');

/** Stands in for claude and codex: runs the script a test gave and hands in its output as the report. */
const FAKE_AGENT = `#!/usr/bin/env bash
tool="$(basename "$0")"
case "$tool $1 $2" in
  "claude auth status") echo "{\\"loggedIn\\": \${FAKE_CLAUDE_SIGNED_IN:-true}}"; exit ;;
  "codex login status") echo "Logged in using ChatGPT"; exit ;;
esac
printf '%s\\n' "$tool $*" >> "$FAKE/calls"
env > "$FAKE/env"
cat > "$FAKE/prompt"
report=/dev/stdout
while [ $# -gt 0 ]; do [ "$1" = -o ] && report="$2"; shift; done
bash "$FAKE/agent.sh" > "$FAKE/report"; status=$?
cat "$FAKE/report" > "$report"
exit $status
`;
const FAKE_PNPM = `#!/usr/bin/env bash
printf '%s\\n' "pnpm $*" >> "$FAKE/calls"
if [ "$1" = verify ] && [ -f "$FAKE/verify.sh" ]; then bash "$FAKE/verify.sh"; fi
`;

export interface Result {
  code: number | null;
  out: string;
}

/** A repository with an origin, and fake agents, in a temporary folder. */
export class Sandbox {
  readonly root = realpathSync(mkdtempSync(join(tmpdir(), 'workflow-test-')));
  readonly main = join(this.root, 'main');
  readonly fake = join(this.root, 'fake');
  readonly env: NodeJS.ProcessEnv;
  feature = '';

  constructor() {
    const bin = join(this.root, 'bin');
    for (const [name, content] of [
      ['claude', FAKE_AGENT],
      ['codex', FAKE_AGENT],
      ['pnpm', FAKE_PNPM],
    ] as const) {
      this.writeTo(join(bin, name), content);
      chmodSync(join(bin, name), 0o755);
    }
    mkdirSync(this.fake);
    this.env = {
      ...process.env,
      PATH: `${bin}:${process.env['PATH']}`,
      FAKE: this.fake,
      GIT_CONFIG_GLOBAL: join(this.root, 'gitconfig'),
      GIT_CONFIG_NOSYSTEM: '1',
      GH_TOKEN: 'secret',
      NX_WORKSPACE_ROOT_PATH: '/elsewhere',
    };
    // Node prints a warning when both are set, which some shells and Nx together do.
    delete this.env['NO_COLOR'];
    delete this.env['FORCE_COLOR'];
    writeFileSync(
      join(this.root, 'gitconfig'),
      '[user]\nname = Test\nemail = test@example.com\n[init]\ndefaultBranch = master\n',
    );
    this.git(this.root, 'init', '-q', '--bare', 'origin.git');
    this.git(this.root, 'clone', '-q', 'origin.git', 'main');
    this.writeTo(join(this.main, 'AGENTS.md'), 'rules\n');
    this.writeTo(join(this.main, '.specify/memory/constitution.md'), 'rules\n');
    this.writeTo(
      join(this.main, 'package.json'),
      '{"scripts": {"verify": "bash tools/verify.sh"}}\n',
    );
    this.writeTo(
      join(this.main, '.gitignore'),
      'node_modules\n.claude/worktrees\n.claude/settings.local.json\n/.agents/agents.local.json\n.specify/feature.json\n',
    );
    this.commitUpstream('start');
  }

  dispose() {
    rmSync(this.root, { recursive: true, force: true });
  }

  git(cwd: string, ...args: string[]): string {
    const result = spawnSync('git', args, {
      cwd,
      env: this.env,
      encoding: 'utf8',
    });
    if (result.status !== 0)
      throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  }

  writeTo(path: string, content: string) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }

  /** Commits everything in the main checkout and pushes it to origin/master. */
  commitUpstream(message: string) {
    this.git(this.main, 'add', '-A');
    this.git(this.main, 'commit', '-q', '-m', message);
    this.git(this.main, 'push', '-q', 'origin', 'HEAD:master');
  }

  cli(...args: string[]): Result {
    const result = spawnSync(process.execPath, [CLI, ...args], {
      cwd: this.main,
      env: this.env,
      encoding: 'utf8',
    });
    return { code: result.status, out: result.stdout + result.stderr };
  }

  /** Starts the script without waiting for it. */
  start(...args: string[]) {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: this.main,
      env: this.env,
      stdio: 'ignore',
    });
    const ended = new Promise<number | null>((resolve) =>
      child.on('exit', (code) => resolve(code)),
    );
    return { child, ended };
  }

  /** Runs the script and fails the test if it fails. */
  ok(...args: string[]): string {
    const { code, out } = this.cli(...args);
    if (code !== 0) throw new Error(`${args.join(' ')} failed:\n${out}`);
    return out;
  }

  get worktree() {
    return join(this.main, '.claude/worktrees', this.feature);
  }
  get folder() {
    return `specs/${this.feature}`;
  }
  get stateFile() {
    return join(this.main, '.git/speckit', this.feature, 'state.json');
  }
  get state(): State {
    return JSON.parse(readFileSync(this.stateFile, 'utf8'));
  }
  head() {
    return this.git(this.worktree, 'rev-parse', 'HEAD');
  }
  dirty() {
    return this.git(this.worktree, 'status', '--porcelain');
  }
  write(path: string, content: string) {
    this.writeTo(join(this.worktree, path), content);
  }
  read(path: string) {
    return readFileSync(join(this.worktree, path), 'utf8');
  }
  has(path: string) {
    return existsSync(join(this.worktree, path));
  }
  fakeFile(name: string) {
    return readFileSync(join(this.fake, name), 'utf8');
  }

  /** Runs a role whose agent is the given bash script, in the worktree. */
  role(role: string, script: string, ...args: string[]): Result {
    this.agent(script);
    return this.cli('run', '1', '--role', role, '--me', 'claude', ...args);
  }
  agent(script: string) {
    writeFileSync(
      join(this.fake, 'agent.sh'),
      `set -e\nD=${this.folder}\n${script}\n`,
    );
  }

  /** Commits a step of /spec the way its coordinator does. */
  step(step: string, ...args: string[]): Result {
    const tree = /reviewed: (\w+)/.exec(this.ok('stage', '1'))?.[1] ?? '';
    return this.cli('commit', '1', '--step', step, '--reviewed', tree, ...args);
  }

  create() {
    const out = this.ok('new', 'greeting');
    this.feature = out.split('\n')[0] ?? '';
  }

  /** A feature whose draft tasks are committed. */
  drafted() {
    this.create();
    this.write(`${this.folder}/spec.md`, '# Spec\n');
    this.expect(this.step('spec'));
    this.expect(this.step('clarify'));
    this.expect(this.role('plan', PLAN));
    this.expect(this.step('plan'));
    this.write(`${this.folder}/tasks.md`, TASKS);
    this.expect(this.step('tasks-draft'));
  }

  /** A feature whose tasks the user approved. */
  approved() {
    this.drafted();
    this.expect(this.role('analyze', 'echo fine'));
    this.expect(this.step('tasks'));
  }

  /** A feature with accepted acceptance tests. */
  tested() {
    this.approved();
    this.expect(this.role('tests', WRITE_TESTS));
    this.ok('accept', '1');
  }

  /** A feature that is ready to publish. */
  built() {
    this.tested();
    this.expect(this.role('implement', IMPLEMENT));
    this.ok('verify', '1');
    this.expect(this.role('converge', 'echo converged'));
    this.expect(this.role('review', 'echo confirmed'));
  }

  private expect({ code, out }: Result) {
    if (code !== 0) throw new Error(out);
  }
}

export const PLAN =
  'printf "# Plan\\n\\n## Needs a human look\\n\\nNothing\\n" > $D/plan.md; echo planned';
export const TASKS = `# Tasks

## Phase 1: Greeting

- [ ] T001 [US1] Write the test in packages/hi/hi.spec.ts
- [ ] T002 [US1] Implement packages/hi/hi.ts
`;
export const MANIFEST = `cat <<'END'
The tests fail as they should.

\`\`\`json
{
  "acceptance": ["packages/hi/hi.spec.ts"],
  "setup": ["packages/hi/vitest.config.mts"],
  "stubs": ["packages/hi/hi.ts"]
}
\`\`\`
END`;
export const TEST_FILES = `mkdir -p packages/hi
echo "test" > packages/hi/hi.spec.ts
echo "config" > packages/hi/vitest.config.mts
echo "throw new Error('not implemented')" > packages/hi/hi.ts
sed -i 's/\\[ \\] T001/[X] T001/' $D/tasks.md`;
export const WRITE_TESTS = `${TEST_FILES}\n${MANIFEST}`;
export const IMPLEMENT = `echo "export const hi = 1" > packages/hi/hi.ts
sed -i 's/\\[ \\] T002/[X] T002/' $D/tasks.md
echo done`;
