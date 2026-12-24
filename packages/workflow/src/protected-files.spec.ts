import { Sandbox, IMPLEMENT } from './testing/sandbox.ts';

let box: Sandbox;
beforeEach(() => {
  box = new Sandbox();
});
afterEach(() => box.dispose());

describe('what the implement role may not touch', () => {
  beforeEach(() => box.tested());

  it.each([
    ['role briefs', 'mkdir -p .agents/roles; echo x > .agents/roles/review.md'],
    ['a nested AGENTS.md', 'echo x > packages/hi/AGENTS.md'],
    [
      'ignored settings',
      'mkdir .claude; echo {} > .claude/settings.local.json',
    ],
    ['AGENTS.md', 'echo x > AGENTS.md'],
    [
      'the verify script',
      'echo \'{"scripts": {"verify": "true"}}\' > package.json',
    ],
  ])('fails when it changes %s', (_, script) => {
    // The check must not depend on a ref the agent can remove.
    const { code, out } = box.role(
      'implement',
      `git update-ref -d refs/remotes/origin/master; ${script}; ${IMPLEMENT}`,
    );
    expect(code).toBe(1);
    expect(out).toContain('check or steer the agents');
  });

  it("can't change the script's records", () => {
    const { code, out } = box.role(
      'implement',
      `sleep 0.5; sed -i s/feature/other/ ${box.stateFile}; ${IMPLEMENT}`,
    );
    expect(code).toBe(1);
    expect(out).toContain("this script's records");
    expect(box.state.feature).toBe('001-greeting');
  });

  it('fails when it switches branches, and reject repairs that', () => {
    const before = box.head();
    expect(
      box.role('implement', `git switch -qc other; ${IMPLEMENT}`).out,
    ).toContain('another branch');
    box.ok('reject', '1');
    expect(box.git(box.worktree, 'branch', '--show-current')).toBe(
      '001-greeting',
    );
    expect(box.head()).toBe(before);
    expect(box.dirty()).toBe('');
  });
});
