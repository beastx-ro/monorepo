import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Sandbox,
  IMPLEMENT,
  PLAN,
  TASKS,
  WRITE_TESTS,
} from './testing/sandbox.ts';

let box: Sandbox;
beforeEach(() => {
  box = new Sandbox();
});
afterEach(() => box.dispose());

describe('an ordinary feature', () => {
  it('goes from new to a merged branch', () => {
    box.built();
    const out = box.ok('ready', '1');
    expect(out).toContain(
      `git push origin ${box.head()}:refs/heads/001-greeting`,
    );
    expect(out).toContain(
      '| 5 | converge | claude | sonnet | medium | accepted |',
    );
    expect(out).toContain(
      '| 3 | tests | codex | gpt-6.2-sol | medium | accepted',
    );
    expect(box.read(`${box.folder}/tasks.md`)).toBe(
      TASKS.replaceAll('[ ]', '[x]'),
    );
    expect(
      box.git(
        box.worktree,
        'log',
        '--reverse',
        '--format=%s',
        'origin/master..',
      ),
    ).toBe(
      [
        'docs(001): spec',
        'docs(001): plan',
        'docs(001): draft tasks',
        'test(001): acceptance tests',
        'feat(001): implement T002',
      ].join('\n'),
    );
    expect(box.ok('status', '1')).toContain('next:     ready');

    expect(box.cli('cleanup', '1').out).toContain("isn't merged");
    box.git(box.worktree, 'push', '-q', 'origin', 'HEAD:master');
    box.ok('cleanup', '1');
    expect(
      box.git(box.main, 'for-each-ref', 'refs/speckit', 'refs/heads/0*'),
    ).toBe('');
    expect(box.ok('status')).toContain('no features yet');
  });

  it('says what comes next at every point', () => {
    const next = () => /next: +(.*)/.exec(box.ok('status', '1'))?.[1];
    box.create();
    expect(next()).toBe('the spec step of /spec');
    box.write(`${box.folder}/spec.md`, 'spec\n');
    box.step('spec');
    box.step('clarify');
    expect(next()).toBe('the plan step of /spec');
    box.role('plan', PLAN);
    box.step('plan');
    box.write(`${box.folder}/tasks.md`, TASKS);
    box.step('tasks-draft');
    expect(next()).toBe('run --role analyze');
    box.role('analyze', 'echo fine');
    expect(next()).toBe('the tasks step of /spec');
    box.step('tasks');
    expect(next()).toBe('run --role tests');
    box.role('tests', WRITE_TESTS);
    expect(box.ok('status', '1')).toContain('is waiting: "accept" or "reject"');
    box.ok('accept', '1');
    expect(next()).toBe('run --role implement');
    box.role('implement', IMPLEMENT);
    expect(next()).toBe('verify');
    box.ok('verify', '1');
    expect(next()).toBe('run --role converge');
    box.role('converge', 'echo converged');
    expect(next()).toBe('run --role review');
  });

  it('gives the agents their brief and no credentials', () => {
    box.tested();
    box.agent(IMPLEMENT);
    const message = join(box.root, 'message.md');
    writeFileSync(message, 'The user prefers "hello".');
    box.ok(
      'run',
      '1',
      '--role',
      'implement',
      '--me',
      'claude',
      '--message',
      message,
    );
    const prompt = box.fakeFile('prompt');
    expect(prompt).toContain('# Rules for every role');
    expect(prompt).toContain('# Implement');
    expect(prompt).toContain('Acceptance tests: packages/hi/hi.spec.ts');
    expect(prompt).toContain('The user prefers "hello".');
    const env = box.fakeFile('env');
    expect(env).not.toMatch(/^(GH_TOKEN|NX_WORKSPACE_ROOT_PATH)=/m);
    expect(env).toContain('GIT_CONFIG_GLOBAL=/dev/null');
    expect(env).toContain('GIT_AUTHOR_NAME=Test');
    expect(box.fakeFile('calls')).toMatch(
      /^codex exec -m gpt-6.2-sol .*\n(.*\n)*claude -p --model sonnet --effort medium/m,
    );
  });
});
