import { join } from 'node:path';
import { Sandbox, PLAN } from './testing/sandbox.ts';

let box: Sandbox;
beforeEach(() => {
  box = new Sandbox();
});
afterEach(() => box.dispose());

describe('new', () => {
  it('numbers features one after the other, also at the same time', async () => {
    box.writeTo(join(box.main, 'specs/007-old/spec.md'), 'old');
    box.commitUpstream('old feature');
    const codes = await Promise.all(
      ['a', 'b', 'c'].map((name) => box.start('new', name).ended),
    );
    expect(codes).toEqual([0, 0, 0]);
    expect(
      box
        .ok('status')
        .trim()
        .split('\n')
        .map((name) => name.slice(0, 3)),
    ).toEqual(['008', '009', '010']);
  });

  it.each(['Bad Name', '../up', '001-x', ''])('refuses the name %j', (name) => {
    expect(box.cli('new', name).code).toBe(1);
  });
});

describe('committing documents', () => {
  it('commits only what was reviewed', () => {
    box.create();
    box.write(`${box.folder}/spec.md`, 'spec\n');
    const tree = /reviewed: (\w+)/.exec(box.ok('stage', '1'))?.[1] ?? '';
    box.write(`${box.folder}/spec.md`, 'something else\n');
    const args = ['commit', '1', '--step', 'spec', '--reviewed', tree];
    expect(box.cli(...args).out).toContain('changed since you reviewed');
    box.write(`${box.folder}/spec.md`, 'spec\n');
    expect(box.cli(...args).code).toBe(0);
  });

  it('refuses files outside the feature and steps out of order', () => {
    box.create();
    box.write(`${box.folder}/spec.md`, 'spec\n');
    expect(box.step('plan').out).toContain('the spec step comes first');
    box.write('code.ts', 'code\n');
    expect(box.cli('stage', '1').out).toContain(
      'uncommitted changes:\ncode.ts',
    );
  });

  it('needs the analyze role before the tasks are approved', () => {
    box.drafted();
    expect(box.step('tasks').out).toContain('analyze role must check');
  });

  it('lets the user go back to an earlier step before approval', () => {
    box.drafted();
    box.write(`${box.folder}/spec.md`, '# Better spec\n');
    expect(box.step('clarify').code).toBe(0);
    expect(box.state.steps).toEqual(['spec', 'clarify']);
  });
});

describe('the plan role', () => {
  it('can run again over its own draft', () => {
    box.create();
    box.write(`${box.folder}/spec.md`, 'spec\n');
    box.step('spec');
    box.step('clarify');
    expect(box.role('plan', PLAN).code).toBe(0);
    expect(box.role('plan', `${PLAN}; echo more >> $D/plan.md`).code).toBe(0);
    expect(box.read(`${box.folder}/plan.md`)).toContain('more');
    expect(
      box.git(
        box.main,
        'show',
        `refs/speckit/001-greeting/attempts/1:${box.folder}/plan.md`,
      ),
    ).not.toContain('more');
  });

  it('may not change the spec', () => {
    box.create();
    box.write(`${box.folder}/spec.md`, 'spec\n');
    box.step('spec');
    box.step('clarify');
    const { code, out } = box.role('plan', `${PLAN}; echo x >> $D/spec.md`);
    expect(code).toBe(1);
    expect(out).toContain('spec.md');
    box.ok('reject', '1');
    expect(box.read(`${box.folder}/spec.md`)).toBe('spec\n');
    expect(box.dirty()).toBe('');
  });
});
