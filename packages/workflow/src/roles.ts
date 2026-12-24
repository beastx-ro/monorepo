import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Role, Settings } from './config.ts';
import { WorkflowError, fail } from './errors.ts';
import type { Feature } from './feature.ts';
import { parseManifest } from './manifest.ts';
import type { Manifest } from './manifest.ts';
import { notable, steeringChanges } from './paths.ts';
import { runAgent, signInProblem } from './process.ts';
import type { Pending, Run } from './state.ts';
import { convergenceProblems, newlyTicked, tickProblems } from './tasks.ts';

const READ_ONLY: Role[] = ['analyze', 'review'];
const HUMAN_LOOK = /^## Needs a human look\s*$/m;

export interface RoleRequest {
  role: Role;
  message?: string;
  /** Existing test files the tests role may change. */
  fix: string[];
  /** Folder with the role briefs. */
  briefs: string;
}

const runFiles = (feature: Feature, number: number) => {
  const folder = join(
    feature.repository.featureFolder(feature.name),
    'runs',
    String(number),
  );
  return {
    folder,
    prompt: join(folder, 'prompt.md'),
    report: join(folder, 'report.md'),
    log: join(folder, 'log.txt'),
  };
};

/** Why a role can't run yet, or undefined. */
function notYet(feature: Feature, role: Role): string | undefined {
  const { state } = feature;
  if (role === 'plan') {
    if (!state.steps.includes('clarify'))
      return 'the spec must be clarified and committed first';
    return state.approved
      ? 'the plan is approved: change it with "commit --step amend"'
      : undefined;
  }
  if (role === 'analyze')
    return state.steps.includes('tasks-draft')
      ? undefined
      : 'the draft tasks must be committed first';
  if (!state.approved) return 'the user must approve the tasks first';
  if (role === 'tests') return undefined;
  if (!state.tests) return 'the acceptance tests must be accepted first';
  if (role === 'review' && state.verified !== state.last)
    return 'run "verify" on this commit first';
  return undefined;
}

function prompt(feature: Feature, request: RoleRequest): string {
  const { state } = feature;
  const { role } = request;
  const brief = (name: string) =>
    readFileSync(join(request.briefs, `${name}.md`), 'utf8').trim();
  const inputs = [
    `- Worktree: ${state.worktree}`,
    `- Branch: ${feature.name}`,
    `- Feature directory: ${feature.folder}`,
    `- The branch starts from commit ${state.base}; its last commit is ${state.last}`,
  ];
  if (state.tests) {
    const { acceptance, setup, stubs } = state.tests.manifest;
    const list = (title: string, paths: string[]) =>
      `- ${title}: ${paths.join(', ') || 'none'}`;
    inputs.push(
      `- Commit of the acceptance tests: ${state.tests.commit}`,
      list('Acceptance tests', acceptance),
      list('Test setup', setup),
      list('Stubs', stubs),
    );
    if (role === 'tests')
      inputs.push(
        `- This is a correction. Existing files you may change: ${request.fix.join(', ') || 'none, only add new files'}`,
      );
  }
  const previous = state.runs.findLast(
    (run) => run.role === role && run.outcome === 'accepted',
  );
  if (role === 'review' && previous)
    inputs.push(
      `- Your previous report: ${runFiles(feature, previous.number).report}, about commit ${previous.head}`,
    );
  return [
    brief('_common'),
    brief(role),
    `# This run\n\n${inputs.join('\n')}`,
    request.message && `## From the coordinator\n\n${request.message.trim()}`,
  ]
    .filter(Boolean)
    .join('\n\n')
    .concat('\n');
}

/** Everything a role changed that it may not change. Fills in the manifest of a tests run. */
function inspect(
  feature: Feature,
  role: Role,
  pending: Pending,
  after: string,
  report: string,
): string[] {
  const { git, state } = feature;
  const { before } = pending;
  const problems: string[] = [];
  const steering = steeringChanges(git, state.base);
  if (steering.length > 0)
    problems.push(
      `it changed files that check or steer the agents: ${steering.join(', ')}`,
    );

  const changes = git.changed(before.tree, after);
  const isNew = (path: string) => git.blob(before.tree, path) === undefined;
  const only = (allowed: (path: string) => boolean, what: string) => {
    const others = changes.filter((path) => !allowed(path));
    if (others.length > 0)
      problems.push(
        `it may only change ${what}, but changed: ${others.join(', ')}`,
      );
  };
  const tasks = (compare: (before: string, after: string) => string[]) => {
    if (!changes.includes(feature.tasksFile)) return;
    const found = compare(
      git.show(before.tree, feature.tasksFile) ?? '',
      git.show(after, feature.tasksFile) ?? '',
    );
    problems.push(...found.map((problem) => `tasks.md: ${problem}`));
  };
  const codeAndTicks = (path: string) =>
    !feature.isDocument(path) || path === feature.tasksFile;

  switch (role) {
    case 'analyze':
    case 'review':
      only(isNew, 'nothing');
      break;
    case 'plan': {
      const kept = ['spec.md', 'tasks.md'].map((f) => `${feature.folder}/${f}`);
      only(
        (path) => feature.isDocument(path) && !kept.includes(path),
        'the plan and its supporting documents',
      );
      if (pending.finished) {
        const plan = git.show(after, `${feature.folder}/plan.md`);
        if (!plan) problems.push('it wrote no plan.md');
        else if (!HUMAN_LOOK.test(plan))
          problems.push('plan.md has no section "## Needs a human look"');
      }
      break;
    }
    case 'tests': {
      only(codeAndTicks, 'tasks.md in the feature directory');
      tasks(tickProblems);
      if (state.tests) {
        const allowed = [...(pending.fix ?? []), feature.tasksFile];
        only(
          (path) => isNew(path) || allowed.includes(path),
          'the files to fix and new files',
        );
      }
      if (!pending.finished) break;
      try {
        const manifest = parseManifest(report);
        const listed = Object.values(manifest).flat();
        const missing = listed.filter((path) => !git.blob(after, path));
        const old = state.tests?.manifest.acceptance ?? [];
        const untouched = manifest.acceptance.filter(
          (path) => !changes.includes(path) && !old.includes(path),
        );
        if (missing.length > 0)
          problems.push(
            `it lists files that don't exist: ${missing.join(', ')}`,
          );
        if (untouched.length > 0)
          problems.push(
            `it lists acceptance tests it didn't write: ${untouched.join(', ')}`,
          );
        if (!state.tests && manifest.acceptance.length === 0)
          problems.push('it wrote no acceptance tests');
        // A test it forgot to list is protected like the others.
        const unlisted = changes.filter(
          (path) =>
            /\.(spec|test)\.[cm]?[jt]sx?$/.test(path) &&
            git.blob(after, path) &&
            !listed.includes(path) &&
            !state.tests?.frozen[path],
        );
        manifest.acceptance.push(...unlisted);
        pending.manifest = manifest;
      } catch (error) {
        if (!(error instanceof WorkflowError)) throw error;
        problems.push(error.message);
      }
      break;
    }
    case 'implement': {
      only(codeAndTicks, 'tasks.md in the feature directory');
      tasks(tickProblems);
      const frozen = feature.differing(after, state.tests?.frozen ?? {});
      if (frozen.length > 0)
        problems.push(
          `it changed the acceptance tests or their setup: ${frozen.join(', ')}`,
        );
      break;
    }
    case 'converge':
      only((path) => path === feature.tasksFile, 'tasks.md');
      tasks(convergenceProblems);
      break;
  }
  return problems;
}

/** Puts commits a role made itself back into the worktree, so that its whole run becomes one commit. */
function foldCommits(feature: Feature, role: Role, before: string): string[] {
  const { git, name } = feature;
  if (git.branch() !== name)
    return [
      'it left the worktree on another branch or in an unfinished rebase',
    ];
  if (feature.head() === before) return [];
  if (
    READ_ONLY.includes(role) ||
    !git.ok(['merge-base', '--is-ancestor', before, 'HEAD'])
  )
    return ['it committed to the branch or rewrote it'];
  feature.saveAttempt(`commits made by the ${role} role`);
  git.run(['reset', '-q', '--soft', before]);
  return [];
}

export async function runRole(
  feature: Feature,
  settings: Settings,
  request: RoleRequest,
): Promise<boolean> {
  const { state } = feature;
  const { role } = request;
  if (request.fix.length > 0 && !(role === 'tests' && state.tests))
    fail('--fix is only for correcting acceptance tests that were accepted');
  feature.require(role === 'plan' ? 'documents' : 'nowhere');
  const wait = notYet(feature, role);
  if (wait) fail(`the ${role} role can't run yet: ${wait}`);
  const unknown = request.fix.filter((path) => !state.tests?.frozen[path]);
  if (unknown.length > 0)
    fail(`not an acceptance test or its setup: ${unknown.join(', ')}`);
  const { agent, model, effort } = settings[role];
  const signIn = signInProblem(agent);
  if (signIn) fail(`${agent} runs the ${role} role but is ${signIn}`);

  feature.writePointer();
  const before = feature.snapshot();
  if (before.tree !== feature.git.treeOf('HEAD'))
    feature.saveAttempt(`draft before the ${role} role`);
  const number = state.runs.length + 1;
  const files = runFiles(feature, number);
  mkdirSync(files.folder, { recursive: true });
  writeFileSync(files.prompt, prompt(feature, request));
  writeFileSync(files.report, '');
  const run: Run = {
    number,
    role,
    agent,
    model,
    effort,
    seconds: 0,
    head: before.head,
    outcome: 'running',
  };
  const pending: Pending = { run: number, before, fix: request.fix };
  state.runs.push(run);
  state.pending = pending;
  feature.save();
  console.log(
    `run ${number}: ${role} by ${agent} (${model}, ${effort} effort), for up to ${settings[role].timeoutMs / 60_000} minutes; its log is ${files.log}`,
  );

  const stateFile = feature.repository.stateFile(feature.name);
  let recorded = '';
  const result = await runAgent(
    feature.git,
    settings[role],
    files,
    settings.killGraceMs,
    (identity) => {
      pending.process = identity;
      feature.save();
      recorded = readFileSync(stateFile, 'utf8');
    },
  );

  const problems: string[] = [];
  let now = '';
  try {
    now = readFileSync(stateFile, 'utf8');
  } catch {
    // Reported just below.
  }
  if (recorded && now !== recorded)
    problems.push("it changed this script's records; they were put back");
  run.seconds = result.seconds;
  delete pending.process;
  const report = readFileSync(files.report, 'utf8');
  if (result.failure) problems.push(`${agent} ${result.failure}`);
  else if (!report.trim()) problems.push('it wrote no report');
  pending.finished = problems.length === 0;
  feature.save();

  problems.push(...foldCommits(feature, role, before.head));
  pending.after = feature.git.snapshot();
  problems.push(...inspect(feature, role, pending, pending.after, report));
  if (report.trim()) console.log(`\n${report.trim()}\n`);

  if (problems.length > 0) {
    run.outcome = 'failed';
    run.reason = problems.join('; ');
    feature.save();
    console.log(
      `run ${number} (${role}) failed:\n- ${problems.join('\n- ')}\n` +
        `Its log is ${files.log}. ` +
        (role === 'implement'
          ? '"accept" keeps what it wrote if only the agent stopped early; '
          : '') +
        '"reject" saves what it left and puts the worktree back.',
    );
    return false;
  }
  if (role === 'tests') {
    run.outcome = 'waiting';
    feature.save();
    console.log(
      `run ${number} (tests) is waiting for you. Check the uncommitted files in ${state.worktree}, then "accept" or "reject" it:`,
    );
    console.log(describeChanges(feature, before.tree, pending.after, false));
    return true;
  }
  await complete(feature, run, pending, pending.after);
  return true;
}

function describeChanges(
  { git }: Feature,
  from: string,
  to: string,
  sinceTests: boolean,
): string {
  const lines = [git.run(['diff', '--stat', from, to]) || 'no files changed'];
  const look = notable(git, from, to, sinceTests);
  if (look.length > 0) lines.push('Look at these:', ...look);
  return lines.join('\n');
}

/** Makes a role's result part of the branch. */
async function complete(
  feature: Feature,
  run: Run,
  pending: Pending,
  after: string,
) {
  const { git, state, number } = feature;
  const { before } = pending;
  const text = (tree: string) => git.show(tree, feature.tasksFile) ?? '';
  let message = `${run.role} finished`;
  switch (run.role) {
    case 'analyze':
    case 'review': {
      const saved = feature.restore(before, `files left by ${run.role}`);
      if (saved) message += `; it left files behind, now only in ${saved}`;
      if (run.role === 'review') state.reviewed = state.last;
      break;
    }
    case 'plan':
      message += '; the plan is an uncommitted draft for the user to approve';
      break;
    case 'tests': {
      const fresh = pending.manifest ?? fail('the tests run has no lists');
      const old = state.tests;
      run.commit = feature.commitAll(
        `test(${number}): ${old ? 'correct the acceptance tests' : 'acceptance tests'}\n`,
      );
      const present = (paths: string[]) =>
        [...new Set(paths)].filter((path) => git.blob('HEAD', path)).sort();
      const manifest: Manifest = {
        acceptance: present([
          ...(old?.manifest.acceptance ?? []),
          ...fresh.acceptance,
        ]),
        setup: present([...(old?.manifest.setup ?? []), ...fresh.setup]),
        stubs: [...new Set([...(old?.manifest.stubs ?? []), ...fresh.stubs])],
      };
      state.tests = {
        commit: run.commit,
        manifest,
        frozen: feature.objects('HEAD', [
          ...manifest.acceptance,
          ...manifest.setup,
        ]),
        stubs: { ...old?.stubs, ...feature.objects('HEAD', fresh.stubs) },
      };
      if (old)
        feature.note(
          'test change',
          `${run.commit.slice(0, 7)} changed ${git.changed(before.head, 'HEAD').join(', ')}`,
        );
      delete state.converged;
      break;
    }
    case 'implement': {
      const ticked = newlyTicked(text(before.tree), text(after));
      run.commit = feature.commitAll(
        `feat(${number}): ${ticked.length > 0 ? `implement ${ticked.join(', ')}` : 'fix what the checks found'}\n`,
      );
      break;
    }
    case 'converge':
      if (after === before.tree) state.converged = state.last;
      else {
        await feature.format([feature.tasksFile]);
        run.commit = feature.commitAll(`docs(${number}): converge\n`);
        delete state.converged;
        message += '; it added tasks to implement';
      }
      break;
  }
  run.outcome = 'accepted';
  // An unfinished implement run keeps why it stopped.
  if (pending.finished) delete run.reason;
  delete state.pending;
  feature.save();
  console.log(`run ${run.number}: ${message}`);
  if (run.commit)
    console.log(
      describeChanges(feature, before.head, run.commit, run.role !== 'tests'),
    );
}

function pendingRun(feature: Feature) {
  const { pending } = feature.state;
  if (!pending) return fail('there is no run to accept or reject');
  if (feature.agentIsRunning()) fail(`run ${pending.run} is still running`);
  return { pending, run: feature.run(pending.run) };
}

export async function accept(feature: Feature) {
  const { pending, run } = pendingRun(feature);
  if (!pending.finished && run.role !== 'implement')
    fail(`the ${run.role} role didn't finish, so there is nothing to accept`);
  const problems = foldCommits(feature, run.role, pending.before.head);
  const after = feature.git.snapshot();
  if (run.role !== 'implement' && after !== pending.after)
    problems.push('the worktree changed after the run ended');
  const report = readFileSync(runFiles(feature, run.number).report, 'utf8');
  problems.push(...inspect(feature, run.role, pending, after, report));
  if (problems.length > 0)
    fail(
      `run ${run.number} (${run.role}) can't be accepted:\n- ${problems.join('\n- ')}`,
    );
  await complete(feature, run, pending, after);
}

export function reject(feature: Feature, why: string | undefined) {
  const { pending, run } = pendingRun(feature);
  const saved = feature.restore(
    pending.before,
    `rejected run ${run.number} (${run.role})`,
  );
  run.outcome = 'rejected';
  const reason = [run.reason, why].filter(Boolean).join('; ');
  if (reason) run.reason = reason;
  delete feature.state.pending;
  feature.writePointer();
  feature.save();
  console.log(
    `run ${run.number} (${run.role}) is rejected` +
      (saved ? `; what it left is saved in ${saved}` : ''),
  );
}
