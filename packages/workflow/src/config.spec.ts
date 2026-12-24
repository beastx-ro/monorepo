import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSettings } from './config.ts';

const shared = join(import.meta.dirname, '../../../.agents/agents.json');

describe('loadSettings', () => {
  let folder: string;
  const load = (local?: unknown, me: 'claude' | 'codex' = 'claude') => {
    const file = join(folder, 'local.json');
    if (local !== undefined) writeFileSync(file, JSON.stringify(local));
    return loadSettings(shared, file, me);
  };
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'workflow-config-'));
  });
  afterEach(() => rmSync(folder, { recursive: true }));

  it('gives the roles that check to the other agent', () => {
    for (const [me, other] of [
      ['claude', 'codex'],
      ['codex', 'claude'],
    ] as const) {
      const settings = load(undefined, me);
      expect(settings.implement.agent).toBe(me);
      expect(settings.tests.agent).toBe(other);
      expect(settings.review.agent).toBe(other);
    }
  });

  it('changes only what the local file overrides', () => {
    const before = load();
    const after = load({
      roles: { implement: { claude: { model: 'haiku' } } },
    });
    expect(after.implement).toEqual({ ...before.implement, model: 'haiku' });
    expect(after.review).toEqual(before.review);
  });

  it.each([
    [{ roles: null }, 'roles.plan is missing'],
    [{ roles: { plan: null } }, 'roles.plan is missing'],
    [{ roles: { plan: { codex: { model: null } } } }, 'roles.plan.codex.model'],
    [
      { roles: { plan: { claude: { model: '--x' } } } },
      'roles.plan.claude.model',
    ],
    [{ roles: { plan: { who: 'me' } } }, 'roles.plan.who'],
    [{ roles: { plan: { timeout_minutes: 0 } } }, 'timeout_minutes'],
    [{ roles: { reviews: {} } }, "roles.reviews isn't a known setting"],
    [[], "isn't a JSON object"],
  ])('rejects %j', (local, message) => {
    expect(() => load(local)).toThrow(message);
  });
});
