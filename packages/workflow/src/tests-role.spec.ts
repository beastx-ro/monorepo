import {
  Sandbox,
  IMPLEMENT,
  MANIFEST,
  TEST_FILES,
  WRITE_TESTS,
} from './testing/sandbox.ts';

let box: Sandbox;
beforeEach(() => {
  box = new Sandbox();
});
afterEach(() => box.dispose());

describe('the tests role', () => {
  it('stays off the branch until it is accepted, and can be rejected', () => {
    box.approved();
    const before = box.head();
    box.role('tests', WRITE_TESTS);
    expect(box.head()).toBe(before);
    expect(box.role('implement', IMPLEMENT).out).toContain(
      '"accept" or "reject"',
    );
    box.ok('reject', '1', '--why', 'US1/AC2 has no test');
    expect(box.head()).toBe(before);
    expect(box.dirty()).toBe('');
    expect(box.has('packages/hi')).toBe(false);
    expect(box.state.tests).toBeUndefined();
    expect(
      box.git(
        box.main,
        'show',
        'refs/speckit/001-greeting/attempts/1:packages/hi/hi.spec.ts',
      ),
    ).toBe('test');
    expect(box.role('tests', WRITE_TESTS).code).toBe(0);
  });

  it('can only be accepted as it was checked', () => {
    box.approved();
    box.role('tests', WRITE_TESTS);
    box.write('packages/hi/hi.spec.ts', 'weaker\n');
    expect(box.cli('accept', '1').out).toContain('changed after the run ended');
  });

  it.each([
    ['lists nothing', `${TEST_FILES}; echo done`, 'no ```json block'],
    [
      'lists a missing file',
      `${TEST_FILES}; rm packages/hi/hi.ts\n${MANIFEST}`,
      "don't exist",
    ],
    [
      'rewords a task',
      `${TEST_FILES}; sed -i s/Implement/Skip/ $D/tasks.md\n${MANIFEST}`,
      'tasks.md: line 6',
    ],
  ])('fails when it %s', (_, script, message) => {
    box.approved();
    const { code, out } = box.role('tests', script);
    expect(code).toBe(1);
    expect(out).toContain(message);
  });

  it('protects a test that is missing from its lists, but not a tsconfig', () => {
    box.approved();
    const extra = 'packages/hi/tsconfig.spec.json packages/hi/more.spec.ts';
    const script = `${TEST_FILES}; touch ${extra}\n${MANIFEST}`;
    expect(box.role('tests', script).code).toBe(0);
    box.ok('accept', '1');
    expect(Object.keys(box.state.tests?.frozen ?? {})).toEqual([
      'packages/hi/hi.spec.ts',
      'packages/hi/more.spec.ts',
      'packages/hi/vitest.config.mts',
    ]);
  });

  it('corrects a test after the code is written', () => {
    box.built();
    const fixed = `echo fixed > packages/hi/hi.spec.ts
echo new > packages/hi/more.spec.ts
printf '%s\\n' '\`\`\`json' '{"acceptance": ["packages/hi/more.spec.ts"], "setup": [], "stubs": []}' '\`\`\`'`;
    const refused = box.role('tests', fixed);
    expect(refused.out).toContain('the files to fix and new files');
    box.ok('reject', '1');
    expect(
      box.role('tests', fixed, '--fix', 'packages/hi/hi.spec.ts').code,
    ).toBe(0);
    box.ok('accept', '1');
    expect(box.state.tests?.manifest.acceptance).toEqual([
      'packages/hi/hi.spec.ts',
      'packages/hi/more.spec.ts',
    ]);
    expect(box.cli('ready', '1').out).toContain('review role has not seen');
    box.ok('verify', '1');
    box.role('converge', 'echo converged');
    box.role('review', 'echo confirmed');
    expect(box.ok('ready', '1')).toMatch(
      /test change: \w+ changed packages\/hi\/hi.spec.ts/,
    );
  });
});
