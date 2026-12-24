import { Sandbox, IMPLEMENT, TASKS } from './testing/sandbox.ts';

let box: Sandbox;
beforeEach(() => {
  box = new Sandbox();
});
afterEach(() => box.dispose());

describe('changes after approval', () => {
  it('amends the spec and builds on', () => {
    box.built();
    box.write(`${box.folder}/spec.md`, '# Amended spec\n');
    box.write(
      `${box.folder}/tasks.md`,
      `${TASKS.replaceAll('[ ]', '[x]')}- [ ] T003 [US1] Say bye\n`,
    );
    expect(box.step('amend').out).toContain('--why');
    expect(box.step('amend', '--why', 'the user wants a farewell').code).toBe(
      0,
    );
    expect(box.role('analyze', 'echo fine').code).toBe(0);
    expect(
      box.role('implement', "sed -i 's/\\[ \\]/[x]/' $D/tasks.md; echo done")
        .code,
    ).toBe(0);
    box.ok('verify', '1');
    box.role('converge', 'echo converged');
    box.role('review', 'echo confirmed');
    expect(box.ok('ready', '1')).toMatch(
      /amendment: \w+: the user wants a farewell/,
    );
  });

  it('stops at commits it did not make until the user trusts them', () => {
    box.built();
    box.write('packages/hi/extra.ts', 'extra\n');
    box.git(box.worktree, 'add', '-A');
    box.git(box.worktree, 'commit', '-qm', 'by hand');
    expect(box.cli('ready', '1').out).toContain('by hand');
    box.ok('trust', '1', '--head', box.head());
    const { out } = box.cli('ready', '1');
    expect(out).toContain('"verify" has not passed');
    expect(out).toContain('review role has not seen this commit');
  });

  it('is not ready with open tasks, stubs or checks', () => {
    box.tested();
    const { code, out } = box.cli('ready', '1');
    expect(code).toBe(1);
    expect(out).toContain('stubs were not replaced: packages/hi/hi.ts');
    expect(out).toContain('T002');
  });

  it('lists binary files, also deleted ones', () => {
    box.tested();
    box.role('implement', `printf '\\0\\1' > logo.png; ${IMPLEMENT}`);
    box.role('implement', 'rm logo.png; echo done');
    box.ok('verify', '1');
    box.role('converge', 'echo converged');
    box.role('review', 'echo confirmed');
    expect(box.ok('ready', '1')).toMatch(/- logo\.png in \w+/);
  });
});
