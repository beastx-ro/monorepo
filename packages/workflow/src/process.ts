import { spawn, spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  openSync,
  closeSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Agent, RoleSettings } from './config.ts';
import type { Git } from './git.ts';

/** Variables that hold GitHub credentials or a way to ask for them. */
const CREDENTIALS = [
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GH_ENTERPRISE_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN',
  'SSH_AUTH_SOCK',
  'GIT_ASKPASS',
  'SSH_ASKPASS',
  'VSCODE_GIT_ASKPASS_MAIN',
  'VSCODE_GIT_ASKPASS_NODE',
  'VSCODE_GIT_ASKPASS_EXTRA_ARGS',
  'VSCODE_GIT_IPC_HANDLE',
  'REMOTE_CONTAINERS_IPC',
  'REMOTE_CONTAINERS_SOCKETS',
];
/** Variables that would make Nx, Spec Kit or git act on another checkout or commit. */
const REDIRECTS = [
  'NX_WORKSPACE_ROOT_PATH',
  'NX_BASE',
  'NX_HEAD',
  'SPECIFY_INIT_DIR',
  'SPECIFY_FEATURE',
  'SPECIFY_FEATURE_DIRECTORY',
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
];

export interface ProcessResult {
  /** Why it failed, or undefined if it succeeded. */
  failure?: string;
  seconds: number;
}

/** The fields of /proc/<pid>/stat after the program's name, or undefined if the process has ended. */
function processFields(pid: number): string[] | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return fields[0] === 'Z' ? undefined : fields;
  } catch {
    return undefined;
  }
}

/** Identifies a process even after its number is used again. */
export function processIdentity(pid: number): string | undefined {
  const fields = processFields(pid);
  return fields && `${pid}:${fields[19]}`;
}

/**
 * Whether anything in a process group still runs. Signalling the group can't tell: it also succeeds for processes
 * that have ended but that nobody collected, which in a container may stay forever.
 */
function groupIsAlive(group: number): boolean {
  return readdirSync('/proc').some(
    (name) =>
      /^\d+$/.test(name) && processFields(Number(name))?.[2] === `${group}`,
  );
}

/** The agents' environment: the user's, without GitHub credentials or anything that points at another checkout. */
export function isolatedEnv(git: Git, ghConfig: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of [...CREDENTIALS, ...REDIRECTS]) delete env[name];
  const identity = (key: string, fallback: string) =>
    git.ok(['config', key]) ? git.run(['config', key]) : fallback;
  const name = identity('user.name', 'agent');
  const email = identity('user.email', 'agent@localhost');
  return {
    ...env,
    GH_CONFIG_DIR: ghConfig,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
  };
}

export function signInProblem(agent: Agent): string | undefined {
  const args = agent === 'codex' ? ['login', 'status'] : ['auth', 'status'];
  const result = spawnSync(agent, args, { encoding: 'utf8' });
  if (result.error) return 'not installed';
  if (agent === 'codex')
    return /^Logged in/m.test(result.stdout + result.stderr)
      ? undefined
      : 'not signed in';
  try {
    return JSON.parse(result.stdout).loggedIn === true
      ? undefined
      : 'not signed in';
  } catch {
    return 'not signed in';
  }
}

interface RunOptions {
  stdin?: string;
  stdout: string;
  stderr: string;
  timeoutMs?: number;
  killGraceMs: number;
  onStart?: (identity: string | undefined) => void;
}

/**
 * Runs a command in its own process group, in the isolated environment. The whole group is stopped when the command
 * ends, when it takes too long and when this process is told to stop, by force if it doesn't stop by itself.
 */
export async function runIsolated(
  git: Git,
  command: string[],
  options: RunOptions,
): Promise<ProcessResult> {
  const [program = '', ...args] = command;
  const ghConfig = mkdtempSync(join(tmpdir(), 'workflow-gh-'));
  const input = options.stdin
    ? openSync(options.stdin, 'r')
    : openSync('/dev/null', 'r');
  const output = openSync(options.stdout, 'w');
  const errors =
    options.stderr === options.stdout ? output : openSync(options.stderr, 'w');
  const started = Date.now();
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  let stop: (reason: string) => void = () => undefined;
  const onSignal = (signal: string) => stop(`stopped by ${signal}`);
  try {
    const child = spawn(program, args, {
      cwd: git.cwd,
      env: isolatedEnv(git, ghConfig),
      detached: true,
      stdio: [input, output, errors],
    });
    const signalGroup = (signal: NodeJS.Signals) => {
      try {
        return child.pid ? process.kill(-child.pid, signal) : false;
      } catch {
        return false;
      }
    };
    let reason: string | undefined;
    const timers: NodeJS.Timeout[] = [];
    stop = (why) => {
      reason ??= why;
      signalGroup('SIGTERM');
      timers.push(
        setTimeout(() => signalGroup('SIGKILL'), options.killGraceMs),
      );
    };
    for (const signal of signals) process.on(signal, onSignal);
    if (options.timeoutMs) {
      const minutes = Math.round((options.timeoutMs / 60_000) * 100) / 100;
      timers.push(
        setTimeout(
          () => stop(`timed out after ${minutes} minutes`),
          options.timeoutMs,
        ),
      );
    }
    const failure = await new Promise<string | undefined>((resolve) => {
      child.on('error', (error) => resolve(`didn't start: ${error.message}`));
      child.on('exit', (code, signal) =>
        resolve(
          code === 0 ? undefined : `ended with ${signal ?? `status ${code}`}`,
        ),
      );
      if (child.pid) options.onStart?.(processIdentity(child.pid));
    });
    for (const timer of timers) clearTimeout(timer);
    // Whatever it left running, such as a development server, could still write to the worktree.
    if (child.pid && groupIsAlive(child.pid)) {
      signalGroup('SIGTERM');
      const deadline = Date.now() + options.killGraceMs;
      while (groupIsAlive(child.pid) && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 20));
      signalGroup('SIGKILL');
    }
    return {
      failure: reason ?? failure,
      seconds: Math.round((Date.now() - started) / 1000),
    };
  } finally {
    for (const signal of signals) process.off(signal, onSignal);
    for (const file of new Set([input, output, errors])) closeSync(file);
    rmSync(ghConfig, { recursive: true, force: true });
  }
}

export interface AgentFiles {
  prompt: string;
  report: string;
  log: string;
}

export function runAgent(
  git: Git,
  settings: RoleSettings,
  files: AgentFiles,
  killGraceMs: number,
  onStart: RunOptions['onStart'],
): Promise<ProcessResult> {
  const common = {
    stdin: files.prompt,
    timeoutMs: settings.timeoutMs,
    killGraceMs,
    onStart,
  };
  const { model, effort } = settings;
  return settings.agent === 'codex'
    ? runIsolated(
        git,
        // Codex's sandbox can't start in the dev container.
        // prettier-ignore
        ['codex', 'exec', '-m', model, '-c', `model_reasoning_effort=${effort}`, '-s', 'danger-full-access',
          '--ephemeral', '-C', git.cwd, '-o', files.report, '-'],
        { ...common, stdout: files.log, stderr: files.log },
      )
    : runIsolated(
        git,
        // prettier-ignore
        ['claude', '-p', '--model', model, '--effort', effort, '--permission-mode', 'bypassPermissions',
          '--no-session-persistence'],
        { ...common, stdout: files.report, stderr: files.log },
      );
}
