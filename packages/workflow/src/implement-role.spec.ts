import { join } from 'node:path';
import { Sandbox, IMPLEMENT } from './testing/sandbox.ts';

let box: Sandbox;
beforeEach(() => {
  box = new Sandbox();
});
afterEach(() => box.dispose());

/** Makes roles time out after half a second. */
const shortTimeouts = () =>
  box.writeTo(
    join(box.main, '.agents/agents.local.json'),
    JSON.stringify({
      kill_grace_seconds: 0.3,
      roles: Object.fromEntries(
        ['tests', 'implement', 'review'].map((role) => [
          role,
          { timeout_minutes: 0.5 / 60 },
        ]),
      ),
    }),
  );

describe('the implement role', () => {
  beforeEach(() => box.tested());

  it('may replace the stubs but not the tests or their setup', () => {
    const { code, out } = box.role(
      'implement',
      `${IMPLEMENT}; echo weaker > packages/hi/hi.spec.ts; echo x > packages/hi/vitest.config.mts`,
    );
    expect(code).toBe(1);
    expect(out).toContain(
      'changed the acceptance tests or their setup: packages/hi/hi.spec.ts, packages/hi/vitest.config.mts',
    );
    expect(box.cli('accept', '1').code).toBe(1);
  });

  it('puts its own commits into one', () => {
    const before = box.head();
    const commit = 'git add -A && git commit -qm wip';
    expect(
      box.role(
        'implement',
        `echo 1 > a.ts; ${commit}; echo 2 > b.ts; ${commit}; ${IMPLEMENT}`,
      ).code,
    ).toBe(0);
    expect(
      box.git(box.worktree, 'rev-list', '--count', `${before}..HEAD`),
    ).toBe('1');
    expect(box.read('a.ts') + box.read('b.ts')).toBe('1\n2\n');
  });

  it('keeps unfinished work when the user wants to', () => {
    shortTimeouts();
    const { code, out } = box.role('implement', `${IMPLEMENT}; sleep 60`);
    expect(code).toBe(1);
    expect(out).toContain('timed out');
    box.ok('accept', '1');
    expect(box.read('packages/hi/hi.ts')).toContain('export const hi');
    expect(box.ok('status', '1')).toMatch(
      /run 4: implement .*: accepted, .*timed out/,
    );
    expect(box.dirty()).toBe('');
  });

  it('never deletes what the user left in the worktree', () => {
    box.write('notes.txt', 'mine');
    const { code, out } = box.role('implement', IMPLEMENT);
    expect(code).toBe(1);
    expect(out).toContain('uncommitted changes:\nnotes.txt');
    expect(box.read('notes.txt')).toBe('mine');
  });

  it('is stopped by force when it ignores its timeout', () => {
    shortTimeouts();
    const { out } = box.role(
      'implement',
      `trap '' TERM; for i in $(seq 100); do sleep 0.1 || true; done; echo late > late.ts`,
    );
    expect(out).toContain('timed out');
    expect(box.has('late.ts')).toBe(false);
  });

  it("can't leave anything running", async () => {
    expect(
      box.role('implement', `(sleep 1; echo late > late.ts) & ${IMPLEMENT}`)
        .code,
    ).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(box.has('late.ts')).toBe(false);
  });
});
