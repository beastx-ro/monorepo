import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fail } from './errors.ts';
import { Feature } from './feature.ts';
import { Git } from './git.ts';
import { notable, steeringChanges } from './paths.ts';
import { STEPS } from './state.ts';
import type { Repository, State, Step } from './state.ts';
import { openTasks } from './tasks.ts';

const UPSTREAM = 'refs/remotes/origin/master';
const VERIFY_TIMEOUT_MS = 60 * 60_000;
const short = (commit: string) => commit.slice(0, 7);

export async function create(repository: Repository, name: string) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || /^\d+-/.test(name))
    fail('the name must be in kebab case and not start with a number');
  const { git, main } = repository;
  git.run(['fetch', '-q', 'origin']);
  const feature = await repository.locked('numbers', 60_000, () => {
    const worktrees = join(main, '.claude', 'worktrees');
    const taken = [
      ...git
        .list(['ls-tree', '-z', '--name-only', UPSTREAM, 'specs/'])
        .map((path) => basename(path)),
      ...git
        .run([
          'for-each-ref',
          '--format=%(refname:lstrip=-1)',
          'refs/heads',
          'refs/remotes/origin',
        ])
        .split('\n'),
      ...(existsSync(worktrees) ? readdirSync(worktrees) : []),
      ...repository.features(),
    ].map((entry) => Number(/^(\d+)-/.exec(entry)?.[1] ?? 0));
    const next = Math.max(0, ...taken) + 1;
    if (next > 999) fail('the feature numbers are used up');
    const full = `${String(next).padStart(3, '0')}-${name}`;
    const worktree = join(worktrees, full);
    const base = git.commitOf(UPSTREAM);
    git.run([
      'worktree',
      'add',
      '-q',
      '--no-track',
      '-b',
      full,
      worktree,
      base,
    ]);
    const state: State = {
      version: 1,
      feature: full,
      worktree,
      base,
      last: base,
      steps: [],
      runs: [],
      notes: [],
      attempts: 0,
    };
    repository.save(state);
    return new Feature(repository, state);
  });
  console.log(`${feature.name}\n${feature.state.worktree}`);
  feature.writePointer();
  await feature.install();
}

/** What to do next, as a command of this script or a step of /spec. */
function next({ state, git, tasksFile }: Feature): string {
  const step = STEPS[state.steps.length];
  if (!state.approved) {
    return step === 'tasks' &&
      !state.runs.some(
        (run) =>
          run.role === 'analyze' &&
          run.outcome === 'accepted' &&
          run.head === state.last,
      )
      ? 'run --role analyze'
      : `the ${step} step of /spec`;
  }
  if (!state.tests) return 'run --role tests';
  if (openTasks(git.show('HEAD', tasksFile) ?? '').length > 0)
    return 'run --role implement';
  if (state.verified !== state.last) return 'verify';
  if (!state.converged) return 'run --role converge';
  if (state.reviewed !== state.last) return 'run --role review';
  return 'ready';
}

export function status(repository: Repository, name: string | undefined) {
  if (name === undefined) {
    console.log(repository.features().join('\n') || 'no features yet');
    return;
  }
  const feature = new Feature(repository, repository.load(name));
  const { state } = feature;
  console.log(
    [
      `feature:  ${state.feature}`,
      `worktree: ${state.worktree}`,
      `commit:   ${short(state.last)}, based on ${short(state.base)}`,
      `steps:    ${state.steps.join(', ') || 'none'}`,
      ...state.runs.map(
        (run) =>
          `run ${run.number}: ${run.role} by ${run.agent} (${run.model}, ${run.effort}): ${run.outcome}${run.reason ? `, ${run.reason}` : ''}`,
      ),
      ...state.notes.map((note) => `${note.kind}: ${note.text}`),
    ].join('\n'),
  );
  const problem = feature.problem('documents');
  console.log(problem ? `problem:  ${problem}` : `next:     ${next(feature)}`);
  const drafts = problem ? [] : feature.uncommitted();
  if (drafts.length > 0) console.log(`draft:    ${drafts.join(', ')}`);
}

export async function stage(feature: Feature) {
  feature.require('documents');
  const { git, folder } = feature;
  await feature.format(feature.uncommitted());
  feature.require('documents');
  git.run(['add', '-A', '--', `:/${folder}`]);
  console.log(git.run(['diff', '--cached']) || 'nothing changed');
  console.log(`\nreviewed: ${git.run(['write-tree'])}`);
}

export function commit(
  feature: Feature,
  step: string,
  reviewed: string,
  why: string | undefined,
) {
  feature.require('documents');
  const { git, state, folder, number } = feature;
  const position = STEPS.indexOf(step as Step);
  if (step !== 'amend' && position < 0)
    fail(`the step must be one of ${STEPS.join(', ')}, amend`);
  if (step === 'amend' && !state.approved)
    fail('nothing is approved yet, so commit the step itself instead');
  if (step === 'amend' && !why) fail('say why with --why');
  if (step !== 'amend' && state.approved)
    fail('the tasks are approved: use --step amend');
  if (position > state.steps.length)
    fail(`the ${STEPS[state.steps.length]} step comes first`);
  if (git.run(['write-tree']) !== reviewed || git.snapshot() !== reviewed)
    fail('the documents changed since you reviewed them: run "stage" again');
  const needed =
    { spec: 'spec', clarify: 'spec', plan: 'plan' }[step] ?? 'tasks';
  if (!git.blob(reviewed, `${folder}/${needed}.md`))
    fail(`${folder}/${needed}.md doesn't exist`);
  if (
    step === 'tasks' &&
    !state.runs.some(
      (run) =>
        run.role === 'analyze' &&
        run.outcome === 'accepted' &&
        run.head === state.last,
    )
  )
    fail('the analyze role must check the draft tasks first');

  const subject = {
    spec: 'spec',
    clarify: 'clarify spec',
    plan: 'plan',
    'tasks-draft': 'draft tasks',
    tasks: 'tasks',
    amend: 'amend spec',
  }[step];
  const before = state.last;
  feature.commitAll(
    `docs(${number}): ${subject}\n${step === 'amend' ? `\n${why}\n` : ''}`,
  );
  if (step === 'amend') {
    delete state.converged;
    feature.note('amendment', `${short(state.last)}: ${why}`);
  } else state.steps = STEPS.slice(0, position + 1);
  if (step === 'amend' || step === 'tasks') state.approved = state.last;
  feature.save();
  console.log(
    state.last === before
      ? `${step}: nothing to commit, recorded as done`
      : `${step}: committed ${short(state.last)}`,
  );
}

/** Records the test files as they are now, after something other than a role changed the branch. */
function refreshTests(feature: Feature, why: string) {
  const { git, state } = feature;
  const { tests } = state;
  if (!tests) return;
  const changed = feature.differing('HEAD', tests.frozen);
  if (changed.length === 0) return;
  const present = (paths: string[]) =>
    paths.filter((path) => git.blob('HEAD', path));
  tests.manifest.acceptance = present(tests.manifest.acceptance);
  tests.manifest.setup = present(tests.manifest.setup);
  tests.frozen = feature.objects('HEAD', [
    ...tests.manifest.acceptance,
    ...tests.manifest.setup,
  ]);
  feature.note('test change', `${why} changed ${changed.join(', ')}`);
}

function finishRebase(feature: Feature, onto: string) {
  const { state } = feature;
  state.base = onto;
  state.last = feature.head();
  delete state.rebase;
  refreshTests(feature, 'the rebase onto origin/master');
  feature.save();
}

function recoverRebase(feature: Feature) {
  const { git, state } = feature;
  if (!state.rebase) return;
  const { from, onto } = state.rebase;
  const active = ['rebase-merge', 'rebase-apply'].some((folder) =>
    existsSync(
      git.run(['rev-parse', '--path-format=absolute', '--git-path', folder]),
    ),
  );
  if (active) {
    const saved = feature.saveAttempt('interrupted rebase');
    git.run(['rebase', '--abort']);
    console.log(`stopped an interrupted rebase; its files are in ${saved}`);
  }
  if (feature.head() === from && git.branch() === feature.name) {
    delete state.rebase;
    feature.save();
    return;
  }
  const merged = git.ok(['merge-tree', '--write-tree', onto, from])
    ? git.run(['merge-tree', '--write-tree', onto, from])
    : undefined;
  if (
    git.branch() !== feature.name ||
    !git.ok(['merge-base', '--is-ancestor', onto, 'HEAD']) ||
    git.treeOf('HEAD') !== merged
  )
    fail(
      `an interrupted rebase left something unexpected. Show the user "git range-diff ${short(state.base)}..${short(from)} ${short(onto)}..HEAD"; if they want to keep it, run "trust"`,
    );
  finishRebase(feature, onto);
  console.log('finished recording an interrupted rebase');
}

/** Brings the worktree back if it is gone, rebases onto origin/master and installs the dependencies. */
export async function sync(feature: Feature) {
  const { repository, state, git, name } = feature;
  repository.git.run(['fetch', '-q', 'origin']);
  if (!existsSync(state.worktree)) {
    const listing = repository.git.run(['worktree', 'list', '--porcelain']);
    const elsewhere = listing
      .split('\n\n')
      .find((entry) => entry.split('\n').includes(`branch refs/heads/${name}`));
    const path = elsewhere?.split('\n')[0]?.replace(/^worktree /, '');
    if (path && path !== state.worktree)
      fail(`the branch ${name} is checked out in ${path}`);
    // --force replaces only the record of this worktree, whose folder is gone.
    // prettier-ignore
    repository.git.run(['worktree', 'add', '-q', '--force', '--no-guess-remote', state.worktree, name]);
    console.log(`created the worktree ${state.worktree} again`);
  }
  recoverRebase(feature);
  feature.require('documents');
  const onto = git.commitOf(UPSTREAM);
  if (git.ok(['merge-base', '--is-ancestor', onto, 'HEAD'])) {
    console.log(`up to date with origin/master (${short(onto)})`);
  } else {
    feature.require('nowhere');
    state.rebase = { from: state.last, onto };
    feature.save();
    // prettier-ignore
    const args = ['-c', 'rebase.autoStash=false', '-c', 'rebase.updateRefs=false',
      'rebase', '-q', '--onto', onto, state.base];
    if (!git.ok(args)) {
      const conflicts = git.run(['diff', '--name-only', '--diff-filter=U']);
      recoverRebase(feature);
      fail(
        `the branch conflicts with origin/master and was left as it was. Conflicts in:\n${conflicts || '(unknown)'}`,
      );
    }
    finishRebase(feature, onto);
    console.log(`rebased onto origin/master (${short(onto)})`);
  }
  feature.require('documents');
  feature.writePointer();
  await feature.install();
}

/** Accepts commits that someone else made on the branch, once the user has looked at them. */
export function trust(feature: Feature, head: string) {
  const { git, state, name, folder } = feature;
  if (state.pending) fail('a run is waiting: "accept" or "reject" it first');
  if (git.branch() !== name) fail(`the worktree isn't on the branch ${name}`);
  if (feature.head() !== git.commitOf(head))
    fail(`the branch is at ${feature.head()}, not at ${head}`);
  const base = git.run(['merge-base', UPSTREAM, 'HEAD']);
  const steering = steeringChanges(git, base);
  if (steering.length > 0)
    fail(
      `these commits change files that check or steer the agents, which belongs in a pull request of its own:\n${steering.join('\n')}`,
    );
  const from = state.last;
  state.base = base;
  state.last = feature.head();
  delete state.rebase;
  delete state.converged;
  refreshTests(feature, 'the user');
  const documents = git
    .changed(from, 'HEAD')
    .filter((path) => path.startsWith(`${folder}/`));
  if (state.approved && documents.length > 0) state.approved = state.last;
  feature.note(
    'commits by someone else',
    `up to ${short(state.last)}, accepted by the user${documents.length > 0 ? `, changing ${documents.join(', ')}` : ''}`,
  );
  feature.save();
  console.log(`the branch is now recorded at ${short(state.last)}`);
}

export async function verify(feature: Feature): Promise<boolean> {
  feature.require('nowhere');
  const { state } = feature;
  const { failure, log } = await feature.pnpm(
    'verify',
    ['verify'],
    VERIFY_TIMEOUT_MS,
  );
  if (failure) {
    const lines = readFileSync(log, 'utf8').trimEnd().split('\n');
    console.log(lines.slice(-80).join('\n'));
    console.log(`\n"pnpm verify" ${failure}; its full output is in ${log}`);
    return false;
  }
  feature.require('nowhere');
  state.verified = state.last;
  feature.save();
  console.log(`"pnpm verify" passed for ${short(state.last)}; see ${log}`);
  return true;
}

/** Checks that the branch can be published, and prints what the pull request must say. */
export function ready(feature: Feature): boolean {
  feature.require('nowhere');
  const { git, state, name, folder, tasksFile } = feature;
  const { approved, tests, last, base } = state;
  const missing: string[] = [];
  if (!approved) missing.push('the user has not approved the tasks');
  else {
    const changed = git
      .changed(approved, 'HEAD')
      .filter((path) => path.startsWith(`${folder}/`) && path !== tasksFile);
    if (changed.length > 0)
      missing.push(`approved documents changed: ${changed.join(', ')}`);
  }
  if (!tests) missing.push('there are no accepted acceptance tests');
  else {
    const changed = feature.differing('HEAD', tests.frozen);
    if (changed.length > 0)
      missing.push(
        `acceptance tests or their setup changed: ${changed.join(', ')}`,
      );
    const left = Object.entries(tests.stubs)
      .filter(([path, object]) => git.blob('HEAD', path) === object)
      .map(([path]) => path);
    if (left.length > 0)
      missing.push(`stubs were not replaced: ${left.join(', ')}`);
  }
  const open = openTasks(git.show('HEAD', tasksFile) ?? '');
  if (open.length > 0) missing.push(`open tasks:\n  ${open.join('\n  ')}`);
  if (state.verified !== last)
    missing.push('"verify" has not passed for this commit');
  if (!state.converged)
    missing.push('the converge role still found work, or has not run');
  if (state.reviewed !== last)
    missing.push('the review role has not seen this commit');
  if (missing.length > 0) {
    console.log(`not ready:\n- ${missing.join('\n- ')}`);
    return false;
  }

  const section = (title: string, lines: string[]) =>
    `### ${title}\n\n${lines.length > 0 ? lines.map((line) => `- ${line}`).join('\n') : 'None'}\n`;
  // Every commit is published, so this includes files that a later commit deletes.
  const binaries = git
    .run([
      'log',
      '--numstat',
      '--no-renames',
      '--format=commit %h',
      `${base}..HEAD`,
    ])
    .split('\n')
    .reduce<{ commit: string; found: string[] }>(
      (seen, line) => {
        if (line.startsWith('commit ')) seen.commit = line.slice(7);
        else if (line.startsWith('-\t-\t'))
          seen.found.push(`${line.slice(4)} in ${seen.commit}`);
        return seen;
      },
      { commit: '', found: [] },
    ).found;
  console.log(
    [
      `ready: ${name} at ${last}\n`,
      '### Who did what\n',
      '| Run | Role | Agent | Model | Effort | Result |',
      '| --- | --- | --- | --- | --- | --- |',
      ...state.runs.map((run) =>
        [
          '',
          run.number,
          run.role,
          run.agent,
          run.model,
          run.effort,
          run.outcome + (run.commit ? ` (${short(run.commit)})` : ''),
          '',
        ]
          .join(' | ')
          .trim(),
      ),
      '',
      section(
        'Notes',
        state.notes.map((note) => `${note.kind}: ${note.text}`),
      ),
      section(
        'Shared configuration and ignore files',
        notable(git, base, last, false),
      ),
      section(
        'Could change how the acceptance tests run',
        notable(git, tests?.commit ?? base, last, true).filter((line) =>
          line.includes('can change how'),
        ),
      ),
      section('Binary files, to look at before pushing', binaries),
      `Read everything that gets published:\n  git log -p ${short(base)}..${short(last)}`,
      `Then push exactly the reviewed commit:\n  git push origin ${last}:refs/heads/${name}`,
    ].join('\n'),
  );
  return true;
}

export function cleanup(feature: Feature, discard: boolean) {
  const { repository, state, name } = feature;
  const { git } = repository;
  if (feature.agentIsRunning()) fail('an agent is still running');
  const worktree = existsSync(state.worktree);
  if (!discard) {
    git.run(['fetch', '-q', 'origin']);
    if (
      !git.ok(['merge-base', '--is-ancestor', `refs/heads/${name}`, UPSTREAM])
    )
      fail(
        `${name} isn't merged into origin/master as it is (a squash merge looks like this too). If the user wants to delete it anyway, use --discard`,
      );
    if (worktree && new Git(state.worktree).run(['status', '--porcelain']))
      fail(`${state.worktree} has uncommitted changes`);
  }
  if (worktree) {
    if (
      dirname(state.worktree) !== join(repository.main, '.claude', 'worktrees')
    )
      fail(`${state.worktree} isn't where this script creates worktrees`);
    git.run([
      'worktree',
      'remove',
      ...(discard ? ['--force'] : []),
      state.worktree,
    ]);
  }
  if (git.ok(['show-ref', '--verify', '--quiet', `refs/heads/${name}`]))
    git.run(['branch', '-q', '-D', name]);
  repository.forget(name);
  console.log(`removed the worktree, branch and records of ${name}`);
}
