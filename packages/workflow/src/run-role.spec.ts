import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const checkout = join(import.meta.dirname, '../../..');

/** Stands in for claude and codex: records what it got and runs $FAKE/agent.sh. */
const FAKE_AGENT = `#!/usr/bin/env bash
case "$1 $2" in
  "auth status") echo '{"loggedIn": true}'; exit ;;
  "login status") echo "$CODEX_STATUS"; exit ;;
esac
echo "$(basename "$0") $*" > "$FAKE/call"; env > "$FAKE/env"; cat > "$FAKE/prompt"
report=/dev/stdout
while [ $# -gt 0 ]; do [ "$1" = -o ] && report="$2"; shift; done
bash "$FAKE/agent.sh" > "$report"
`;

let fake: string;
let repo: string;
let env: NodeJS.ProcessEnv;

function sh(script: string) {
  const { status, stderr } = spawnSync('bash', ['-ec', script], {
    cwd: repo,
    env,
    encoding: 'utf8',
  });
  if (status !== 0) throw new Error(stderr);
}

function cli(...args: string[]) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [join(import.meta.dirname, 'run-role.ts'), '--me', 'claude', ...args],
    { cwd: repo, env, encoding: 'utf8' },
  );
  return { status, out: stdout + stderr };
}

function run(role: string, script: string, ...args: string[]) {
  writeFileSync(join(fake, 'agent.sh'), script);
  return cli('--role', role, ...args);
}

const got = (name: string) => readFileSync(join(fake, name), 'utf8');

beforeEach(() => {
  fake = mkdtempSync(join(tmpdir(), 'run-role-'));
  repo = join(fake, 'repo');
  env = {
    ...process.env,
    PATH: `${fake}:${process.env['PATH']}`,
    TMPDIR: fake,
    FAKE: fake,
    CODEX_STATUS: 'Logged in using ChatGPT',
    GH_TOKEN: 'secret',
  };
  for (const agent of ['claude', 'codex']) {
    writeFileSync(join(fake, agent), FAKE_AGENT);
    chmodSync(join(fake, agent), 0o755);
  }
  mkdirSync(join(repo, '.agents'), { recursive: true });
  for (const path of ['.agents/agents.json', '.agents/roles'])
    cpSync(join(checkout, path), join(repo, path), { recursive: true });
  sh(`git init -q -b master
    git config user.name Test; git config user.email test@example.com
    echo .agents/agents.local.json > .gitignore
    git add -A; git commit -qm start; git update-ref refs/remotes/origin/master HEAD
    git switch -qc 001-greeting
    mkdir -p hi; echo test > hi/hi.spec.ts; echo config > hi/vitest.config.mts; echo stub > hi/hi.ts
    git add -A; git commit -qm 'test(001): acceptance tests'`);
});
afterEach(() => rmSync(fake, { recursive: true, force: true }));

it('gives each role its agent, model, brief and message, but no credentials', () => {
  const message = join(fake, 'message.md');
  writeFileSync(message, 'Prefer "hello".');
  const { status, out } = run(
    'review',
    'echo looks fine',
    '--message',
    message,
  );
  expect(out).toContain('looks fine');
  expect(status).toBe(0);
  const { model, effort } = JSON.parse(
    readFileSync(join(repo, '.agents/agents.json'), 'utf8'),
  ).roles.review.codex;
  expect(got('call')).toContain(
    `codex exec -m ${model} -c model_reasoning_effort=${effort}`,
  );
  expect(got('prompt')).toMatch(
    /Rules for every role[^]*Review a build[^]*specs\/001-greeting[^]*Prefer "hello"/,
  );
  expect(got('env')).not.toContain('GH_TOKEN');
});

it("uses this machine's overrides", () => {
  writeFileSync(
    join(repo, '.agents/agents.local.json'),
    '{"roles": {"implement": {"claude": {"model": "haiku"}}}}',
  );
  expect(run('implement', 'echo done').status).toBe(0);
  expect(got('call')).toMatch(/^claude -p --model haiku --effort \w+/);
});

it('lets the implementer replace stubs and add files', () => {
  const { status } = run(
    'implement',
    'echo code > hi/hi.ts; echo > hi/new.spec.ts; echo done',
  );
  expect(status).toBe(0);
});

it.each([
  ['implement', 'echo weaker > hi/hi.spec.ts', 'hi/hi.spec.ts'],
  ['implement', 'rm hi/hi.spec.ts', 'hi/hi.spec.ts'],
  [
    'implement',
    'echo x > hi/vitest.config.mts; git commit -qam x',
    'hi/vitest.config.mts',
  ],
  ['implement', 'echo x > .agents/roles/review.md', '.agents/roles/review.md'],
  ['tests', 'echo x > hi/AGENTS.md', 'hi/AGENTS.md'],
  ['review', 'echo x > hi/hi.ts', 'hi/hi.ts'],
])('fails when %s runs: %s', (role, script, path) => {
  const { status, out } = run(role, `${script}; echo done`);
  expect(status).toBe(1);
  expect(out).toContain(`may not change:\n${path}`);
});

it('implements only once the tests are committed', () => {
  sh('git reset -q --hard origin/master');
  expect(run('implement', 'echo done').out).toContain('commit the tests first');
});

it('lets the tests role correct a test', () => {
  expect(run('tests', 'echo better > hi/hi.spec.ts; echo done').status).toBe(0);
});

it.each([
  ['fails', 'echo half; exit 3', 'exit status 3'],
  ['says nothing', 'true', 'wrote no report'],
])('fails when the agent %s', (_, script, message) => {
  const { status, out } = run('review', script);
  expect(status).toBe(1);
  expect(out).toContain(message);
});

it('fails when the agent takes too long', () => {
  writeFileSync(
    join(repo, '.agents/agents.local.json'),
    '{"roles": {"implement": {"timeout_minutes": 0.005}}}',
  );
  const { status, out } = run('implement', 'exec sleep 3');
  expect(status).toBe(1);
  expect(out).toContain('ETIMEDOUT');
});

it('runs only on a feature branch, for a known role, with agents signed in', () => {
  expect(cli('--role', 'reviewer').out).toContain('unknown role');
  expect(cli('--check').status).toBe(0);
  env['CODEX_STATUS'] = 'Not logged in';
  expect(cli('--check').out).toContain('not signed in: codex');
  expect(run('review', 'echo ok').out).toContain('codex is not installed');
  sh('git switch -q master');
  expect(run('implement', 'echo ok').out).toContain("feature's worktree");
});
