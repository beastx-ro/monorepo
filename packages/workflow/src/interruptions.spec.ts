import { readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Sandbox, IMPLEMENT } from './testing/sandbox.ts';

let box: Sandbox;
beforeEach(() => {
  box = new Sandbox();
});
afterEach(() => box.dispose());

describe('interruptions', () => {
  const untilRunning = async () => {
    while (!box.state.pending?.process)
      await new Promise((resolve) => setTimeout(resolve, 20));
  };

  it('stops the agent when it is told to stop', async () => {
    box.tested();
    box.agent('sleep 2; echo late > late.ts');
    const { child, ended } = box.start(
      'run',
      '1',
      '--role',
      'implement',
      '--me',
      'claude',
    );
    await untilRunning();
    expect(box.cli('verify', '1').out).toContain(
      'another command is still working',
    );
    child.kill('SIGTERM');
    expect(await ended).toBe(1);
    expect(box.state.runs.at(-1)?.reason).toContain('stopped by SIGTERM');
    box.ok('reject', '1');
  });

  it('recovers after it was killed, but not while the agent still works', async () => {
    box.tested();
    box.agent('sleep 1.5; echo late > late.ts');
    const { child, ended } = box.start(
      'run',
      '1',
      '--role',
      'implement',
      '--me',
      'claude',
    );
    await untilRunning();
    child.kill('SIGKILL');
    await ended;
    expect(box.cli('reject', '1').out).toContain('still running');
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(box.ok('status', '1')).toContain('is interrupted');
    box.ok('reject', '1');
    expect(box.has('late.ts')).toBe(false);
    expect(box.role('implement', IMPLEMENT).code).toBe(0);
  });

  it("writes Spec Kit's pointer as a file, not through a link", () => {
    box.tested();
    const victim = join(box.root, 'victim');
    writeFileSync(victim, 'mine');
    unlinkSync(join(box.worktree, '.specify/feature.json'));
    symlinkSync(victim, join(box.worktree, '.specify/feature.json'));
    expect(box.role('implement', IMPLEMENT).code).toBe(0);
    expect(box.read('.specify/feature.json')).toContain(box.folder);
    expect(readFileSync(victim, 'utf8')).toBe('mine');
  });
});
