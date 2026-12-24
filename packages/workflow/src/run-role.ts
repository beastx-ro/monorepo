/**
 * Runs one role of /spec or /build (.agents/roles/<role>.md) in the current worktree, with the agent and model
 * .agents/agents.json gives it.
 *
 *   node packages/workflow/src/run-role.ts --me <claude|codex> --role <role> [--message <file>]
 *   node packages/workflow/src/run-role.ts --me <claude|codex> --check
 *
 * --me is the tool the user is talking to. --check only checks that both agents are signed in. The run fails if the
 * agent fails, or if it changed files that role may not change. Nothing is undone or committed.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, openSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

/** What checks or steers the agents. */
const STEERING =
  /(^|\/)(\.agents|\.claude|\.codex|\.specify|\.github)\/|(^|\/)(AGENTS|CLAUDE)\.md$|^tools\/verify\.sh$|^packages\/workflow\//;
/** Tests, and what decides how they run. */
const TESTS =
  /\.(spec|test)\.[cm]?[jt]sx?$|(^|\/)e2e\/|(^|\/)(vite|vitest|playwright)\.config\./;

const { values } = parseArgs({
  options: {
    me: { type: 'string' },
    role: { type: 'string' },
    message: { type: 'string' },
    check: { type: 'boolean' },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function git(...args: string[]): string[] {
  const { status, stdout, stderr } = spawnSync('git', args, {
    encoding: 'utf8',
  });
  if (status !== 0) fail(`git ${args[0]} failed: ${stderr}`);
  return stdout.split(/[\0\n]/).filter(Boolean);
}

function signedIn(agent: string): boolean {
  const args = agent === 'codex' ? ['login', 'status'] : ['auth', 'status'];
  const { stdout, stderr } = spawnSync(agent, args, { encoding: 'utf8' });
  return /^Logged in|"loggedIn":\s*true/m.test(`${stdout}${stderr}`);
}

const { me, role = '' } = values;
if (me !== 'claude' && me !== 'codex') fail('--me must be claude or codex');
if (values.check) {
  const missing = ['claude', 'codex'].filter((agent) => !signedIn(agent));
  if (missing.length > 0)
    fail(`not installed or not signed in: ${missing.join(', ')}`);
  console.log('claude and codex are signed in');
  process.exit();
}

const [worktree = ''] = git('rev-parse', '--show-toplevel');
const [branch = ''] = git('branch', '--show-current');
const [common = ''] = git(
  'rev-parse',
  '--path-format=absolute',
  '--git-common-dir',
);
if (!/^\d{3}-/.test(branch))
  fail(`run this in a feature's worktree, not on the branch "${branch}"`);
process.chdir(worktree);

const load = (path: string) =>
  existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).roles?.[role] : {};
const shared = load('.agents/agents.json') ?? fail(`unknown role: "${role}"`);
const local = load(join(dirname(common), '.agents/agents.local.json')) ?? {};
const settings = { ...shared, ...local };
const agent =
  settings.who === 'same' ? me : me === 'claude' ? 'codex' : 'claude';
const { model, effort } = { ...shared[agent], ...local[agent] };
if (!model || !effort) fail(`no model or effort for ${role} by ${agent}`);
if (!signedIn(agent)) fail(`${agent} is not installed or not signed in`);

// Tests count as accepted once they are in a commit called "test(<NNN>): ...".
const tests = new Set(
  git(
    'log',
    '-z',
    '--format=',
    '--name-only',
    `--grep=^test(${branch.slice(0, 3)})`,
    'origin/master..HEAD',
  ).filter((path) => TESTS.test(path)),
);
if (role === 'implement' && tests.size === 0)
  fail(`commit the tests first, as "test(${branch.slice(0, 3)}): ..."`);
const readOnly = role === 'analyze' || role === 'review';
if (readOnly && git('status', '--porcelain').length > 0)
  fail(`commit everything before the ${role} role`);
const [before = ''] = git('rev-parse', 'HEAD');

const folder = mkdtempSync(join(tmpdir(), `${branch}-${role}-`));
const report = join(folder, 'report.md');
const log = join(folder, 'log.txt');
const brief = (name: string) =>
  readFileSync(`.agents/roles/${name}.md`, 'utf8');
const prompt = [
  brief('_common'),
  brief(role),
  `# This run\n\nWorktree: ${worktree}\nBranch: ${branch}\nFeature directory: specs/${branch}`,
  values.message ? readFileSync(values.message, 'utf8') : '',
].join('\n');

// No GitHub credentials, so that no agent pushes by accident. This isn't isolation: it can still read every file.
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) =>
      !/^(GH_|GITHUB_|VSCODE_GIT_|REMOTE_CONTAINERS|SPECIFY_|SSH_AUTH_SOCK|(GIT|SSH)_ASKPASS|NX_WORKSPACE_ROOT_PATH)/.test(
        name,
      ),
  ),
);
Object.assign(env, {
  GH_CONFIG_DIR: folder,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
});
// prettier-ignore
const args = agent === 'codex'
  // Codex's sandbox can't start in the dev container.
  ? ['exec', '-m', model, '-c', `model_reasoning_effort=${effort}`, '-s', 'danger-full-access', '--ephemeral',
     '-o', report, '-']
  : ['-p', '--model', model, '--effort', effort, '--permission-mode', 'bypassPermissions', '--no-session-persistence'];
console.log(`${role}: ${agent}, ${model}, ${effort} effort; log: ${log}`);
const logFile = openSync(log, 'w');
const run = spawnSync(agent, args, {
  env,
  input: prompt,
  stdio: ['pipe', agent === 'codex' ? logFile : openSync(report, 'w'), logFile],
  timeout: settings.timeout_minutes * 60_000,
  killSignal: 'SIGKILL',
});
const text = existsSync(report) ? readFileSync(report, 'utf8').trim() : '';
console.log(`\n${text}\n`);

// Also covers what the agent committed itself.
const changed = [
  ...git('diff', '-z', '--name-only', '--no-renames', before),
  ...git('ls-files', '-z', '--others', '--exclude-standard'),
];
const forbidden = changed.filter(
  (path) =>
    readOnly || STEERING.test(path) || (role !== 'tests' && tests.has(path)),
);
if (forbidden.length > 0)
  fail(`${role} changed files it may not change:\n${forbidden.join('\n')}`);
if (run.error || run.status !== 0)
  fail(`${agent} failed: ${run.error?.message ?? `exit status ${run.status}`}`);
if (!text) fail(`${agent} wrote no report`);
