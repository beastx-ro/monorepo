import { Sandbox } from './testing/sandbox.ts';

let box: Sandbox;
beforeEach(() => {
  box = new Sandbox();
});
afterEach(() => box.dispose());

describe('the command line', () => {
  it('checks sign-in', () => {
    expect(box.ok('agents', '--me', 'claude')).toContain(
      'review: codex (gpt-6.3-astra, high effort)',
    );
    box.env['FAKE_CLAUDE_SIGNED_IN'] = 'false';
    const { code, out } = box.cli('agents', '--me', 'claude');
    expect(code).toBe(1);
    expect(out).toContain('plan: claude (opus, high effort) is not signed in');
  });

  it.each([
    [['frobnicate'], 'unknown command'],
    [['run', '1', '--role', 'plan', '--me', 'claude'], 'no feature 1'],
    [['agents'], '--me must be'],
    [['ready', '1', '--discard'], "doesn't take --discard"],
    [['ready', '1', '--nope'], 'Unknown option'],
    [['commit'], 'wrong number of arguments'],
  ])('refuses %j', (args, message) => {
    const { code, out } = box.cli(...args);
    expect(code).toBe(1);
    expect(out).toContain(message);
  });
});
