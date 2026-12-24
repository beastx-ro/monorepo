import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import * as commands from './commands.ts';
import {
  ROLES,
  isAgent,
  isRole,
  loadSettings,
  localSettingsFile,
  settingsFile,
} from './config.ts';
import { WorkflowError, fail } from './errors.ts';
import { Feature } from './feature.ts';
import { signInProblem } from './process.ts';
import { accept, reject, runRole } from './roles.ts';
import { Repository } from './state.ts';

const USAGE = `Keeps the books of /spec and /build. Run it with node, from any checkout of the repository.

  agents --me <claude|codex>            check that every role's agent is set up and signed in
  new <name>                            create a feature: number, branch, worktree
  status [<feature>]                    where a feature stands and what comes next
  sync <feature>                        rebase onto origin/master, install, repair an interrupted rebase

  stage <feature>                       format and stage the documents, and print the diff to review
  commit <feature> --step <step> --reviewed <tree> [--why <text>]
                                        commit what "stage" printed; steps: spec, clarify, plan, tasks-draft,
                                        tasks, and amend for changes after the user approved the tasks

  run <feature> --role <role> --me <claude|codex> [--message <file>] [--fix <file>]...
                                        run a role: ${ROLES.join(', ')}
  accept <feature>                      keep the result of a tests run, or of an implement run that stopped early
  reject <feature> [--why <text>]       save what a run left and put the worktree back
  verify <feature>                      run "pnpm verify" and record that it passed

  note <feature> --kind <kind> --text <text>
                                        record something for the pull request, such as a rejected finding
  trust <feature> --head <commit>       keep commits someone else made, after the user has looked at them
  ready <feature>                       check that the branch can be published, and print what to publish
  cleanup <feature> [--discard]         remove a merged feature's worktree, branch and records
`;

/** This script's own checkout: its settings and briefs apply, not those of the feature's branch. */
const CHECKOUT = join(import.meta.dirname, '..', '..', '..');

const OPTIONS = {
  me: { type: 'string' },
  step: { type: 'string' },
  reviewed: { type: 'string' },
  why: { type: 'string' },
  role: { type: 'string' },
  message: { type: 'string' },
  fix: { type: 'string', multiple: true },
  kind: { type: 'string' },
  text: { type: 'string' },
  head: { type: 'string' },
  discard: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

/** The options each command takes, and how many arguments. */
const COMMANDS: Record<string, { options: string[]; arguments: number[] }> = {
  agents: { options: ['me'], arguments: [0] },
  new: { options: [], arguments: [1] },
  status: { options: [], arguments: [0, 1] },
  sync: { options: [], arguments: [1] },
  stage: { options: [], arguments: [1] },
  commit: { options: ['step', 'reviewed', 'why'], arguments: [1] },
  run: { options: ['role', 'me', 'message', 'fix'], arguments: [1] },
  accept: { options: [], arguments: [1] },
  reject: { options: ['why'], arguments: [1] },
  verify: { options: [], arguments: [1] },
  note: { options: ['kind', 'text'], arguments: [1] },
  trust: { options: ['head'], arguments: [1] },
  ready: { options: [], arguments: [1] },
  cleanup: { options: ['discard'], arguments: [1] },
};

async function main(): Promise<boolean> {
  const { values, positionals } = parseArgs({
    options: OPTIONS,
    allowPositionals: true,
  });
  const [command = '', ...args] = positionals;
  if (values.help || command === '') {
    console.log(USAGE);
    return values.help === true;
  }
  const known = COMMANDS[command];
  if (!known) return fail(`unknown command: ${command}\n\n${USAGE}`);
  const extra = Object.keys(values).filter(
    (option) => !known.options.includes(option),
  );
  if (extra.length > 0) fail(`${command} doesn't take --${extra.join(', --')}`);
  if (!known.arguments.includes(args.length))
    fail(`wrong number of arguments for ${command}\n\n${USAGE}`);
  const required = (option: 'step' | 'reviewed' | 'kind' | 'text' | 'head') =>
    values[option] ?? fail(`${command} needs --${option}`);

  const repository = new Repository(process.cwd());
  const settings = () => {
    if (!isAgent(values.me))
      return fail(
        '--me must be the tool the user is talking to: claude or codex',
      );
    return loadSettings(
      settingsFile(CHECKOUT),
      localSettingsFile(repository.main),
      values.me,
    );
  };

  const [name = ''] = args;
  if (command === 'agents') {
    const all = settings();
    let ok = true;
    for (const role of ROLES) {
      const { agent, model, effort } = all[role];
      const problem = signInProblem(agent);
      if (problem) ok = false;
      console.log(
        `${role}: ${agent} (${model}, ${effort} effort)${problem ? ` is ${problem}` : ''}`,
      );
    }
    return ok;
  }
  if (command === 'new') {
    await commands.create(repository, name);
    return true;
  }
  if (command === 'status') {
    commands.status(repository, name ? repository.find(name) : undefined);
    return true;
  }

  const found = repository.find(name);
  return repository.locked(found, 0, async () => {
    const feature = new Feature(repository, repository.load(found));
    switch (command) {
      case 'sync':
        await commands.sync(feature);
        return true;
      case 'stage':
        await commands.stage(feature);
        return true;
      case 'commit':
        commands.commit(
          feature,
          required('step'),
          required('reviewed'),
          values.why,
        );
        return true;
      case 'run': {
        if (!isRole(values.role))
          return fail(`--role must be one of ${ROLES.join(', ')}`);
        return runRole(feature, settings(), {
          role: values.role,
          message: values.message && readFileSync(values.message, 'utf8'),
          fix: values.fix ?? [],
          briefs: join(CHECKOUT, '.agents', 'roles'),
        });
      }
      case 'accept':
        await accept(feature);
        return true;
      case 'reject':
        reject(feature, values.why);
        return true;
      case 'verify':
        return commands.verify(feature);
      case 'note':
        feature.note(required('kind'), required('text'));
        feature.save();
        return true;
      case 'trust':
        commands.trust(feature, required('head'));
        return true;
      case 'ready':
        return commands.ready(feature);
      default:
        commands.cleanup(feature, values.discard ?? false);
        return true;
    }
  });
}

try {
  process.exitCode = (await main()) ? 0 : 1;
} catch (error) {
  const code = (error as NodeJS.ErrnoException).code ?? '';
  if (
    !(error instanceof WorkflowError) &&
    !/^(ERR_PARSE_ARGS|ENOENT)/.test(code)
  )
    throw error;
  console.error((error as Error).message);
  process.exitCode = 1;
}
