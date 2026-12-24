import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Sandbox, IMPLEMENT } from './testing/sandbox.ts';

let box: Sandbox;
beforeEach(() => {
  box = new Sandbox();
});
afterEach(() => box.dispose());

describe('sync', () => {
  const upstream = (path: string, content: string) => {
    box.writeTo(join(box.main, path), content);
    box.commitUpstream(`change ${path}`);
  };

  it('rebases onto origin/master, including changed rules', () => {
    box.tested();
    upstream('AGENTS.md', 'new rules\n');
    box.ok('sync', '1');
    expect(box.read('AGENTS.md')).toBe('new rules\n');
    expect(box.state.last).toBe(box.head());
    expect(box.role('implement', IMPLEMENT).code).toBe(0);
  });

  it('leaves the branch alone when it conflicts', () => {
    box.tested();
    const before = box.head();
    upstream('packages/hi/hi.ts', 'theirs\n');
    const { code, out } = box.cli('sync', '1');
    expect(code).toBe(1);
    expect(out).toContain('Conflicts in:\npackages/hi/hi.ts');
    expect(box.head()).toBe(before);
    expect(box.dirty()).toBe('');
    expect(box.state.rebase).toBeUndefined();
  });

  const interrupt = () => {
    const state = box.state;
    const onto = box.git(box.main, 'rev-parse', 'origin/master');
    state.rebase = { from: state.last, onto };
    writeFileSync(box.stateFile, JSON.stringify(state));
    return ['rebase', '-q', '--onto', onto, state.base];
  };

  it('stops a rebase that was interrupted by a conflict', () => {
    box.tested();
    const before = box.head();
    upstream('packages/hi/hi.ts', 'theirs\n');
    const args = interrupt();
    expect(() => box.git(box.worktree, ...args)).toThrow();
    expect(box.ok('status', '1')).toContain('a rebase was interrupted');
    expect(box.cli('sync', '1').out).toContain('stopped an interrupted rebase');
    expect(box.head()).toBe(before);
    expect(box.git(box.worktree, 'branch', '--show-current')).toBe(
      '001-greeting',
    );
  });

  it('recognises a rebase that finished without being recorded', () => {
    box.tested();
    upstream('other.ts', 'other\n');
    box.git(box.worktree, ...interrupt());
    expect(box.ok('sync', '1')).toContain('finished recording');
    expect(box.state.last).toBe(box.head());
  });

  it('creates a missing worktree again', () => {
    box.tested();
    rmSync(box.worktree, { recursive: true });
    expect(box.ok('status', '1')).toContain('is gone');
    box.ok('sync', '1');
    expect(box.has('packages/hi/hi.spec.ts')).toBe(true);
  });
});
