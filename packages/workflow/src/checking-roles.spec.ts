import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Sandbox, IMPLEMENT } from './testing/sandbox.ts';

let box: Sandbox;
beforeEach(() => {
  box = new Sandbox();
});
afterEach(() => box.dispose());

describe('the roles that check', () => {
  beforeEach(() => {
    box.tested();
    box.role('implement', IMPLEMENT);
  });

  it('review only a verified commit', () => {
    expect(box.role('review', 'echo ok').out).toContain('run "verify"');
  });

  it("don't record a review that failed or said nothing", () => {
    box.ok('verify', '1');
    for (const script of ['echo half; exit 3', 'true']) {
      expect(box.role('review', script).code).toBe(1);
      expect(box.cli('accept', '1').out).toContain("didn't finish");
      box.ok('reject', '1');
    }
    expect(box.state.reviewed).toBeUndefined();
  });

  it('may leave files behind, which are moved out of the way', () => {
    box.ok('verify', '1');
    expect(box.role('review', 'echo x > shot.txt; echo ok').out).toContain(
      'attempts/1',
    );
    expect(box.has('shot.txt')).toBe(false);
    expect(box.state.reviewed).toBe(box.head());
  });

  it.each([
    ['edit', 'echo x > packages/hi/hi.ts; echo ok'],
    ['commit', 'echo x > a; git add a; git commit -qm x; echo ok'],
  ])("don't pass when they %s", (_, script) => {
    box.ok('verify', '1');
    const before = box.head();
    expect(box.role('review', script).code).toBe(1);
    box.ok('reject', '1');
    expect(box.head()).toBe(before);
    expect(box.read('packages/hi/hi.ts')).toContain('export const hi');
  });

  it('send the work back when converge finds a gap', () => {
    const append =
      "printf '\\n## Phase 2: Convergence\\n\\n- [ ] T003 Greet by name per FR-002 (missing)\\n' >> $D/tasks.md; echo gaps";
    expect(box.role('converge', append).code).toBe(0);
    expect(box.ok('status', '1')).toContain('next:     run --role implement');
    expect(
      box.role('converge', 'echo "Do this." >> $D/tasks.md; echo gaps').code,
    ).toBe(1);
  });

  it('notice a failing pnpm verify', () => {
    writeFileSync(join(box.fake, 'verify.sh'), 'echo "1 test failed"; exit 1');
    const { code, out } = box.cli('verify', '1');
    expect(code).toBe(1);
    expect(out).toContain('1 test failed');
    expect(box.state.verified).toBeUndefined();
  });
});
