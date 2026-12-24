import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fail } from './errors.ts';

export const ROLES = [
  'plan',
  'analyze',
  'tests',
  'implement',
  'converge',
  'review',
] as const;
export type Role = (typeof ROLES)[number];

export const AGENTS = ['claude', 'codex'] as const;
export type Agent = (typeof AGENTS)[number];

export interface RoleSettings {
  agent: Agent;
  model: string;
  effort: string;
  timeoutMs: number;
}

export type Settings = Record<Role, RoleSettings> & { killGraceMs: number };

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function merge(base: Json, override: Json): Json {
  const result: Json = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = result[key];
    result[key] =
      isObject(current) && isObject(value) ? merge(current, value) : value;
  }
  return result;
}

function read(path: string): Json {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return fail(`can't read ${path}: ${(error as Error).message}`);
  }
  return isObject(value) ? value : fail(`${path} isn't a JSON object`);
}

export const isRole = (value: unknown): value is Role =>
  ROLES.includes(value as Role);
export const isAgent = (value: unknown): value is Agent =>
  AGENTS.includes(value as Agent);

/**
 * Settings of every role for the tool the user is talking to: `.agents/agents.json`, with this machine's
 * `.agents/agents.local.json` on top. Reports everything that is wrong, so that no role fails halfway through a build.
 */
export function loadSettings(
  sharedFile: string,
  localFile: string,
  me: Agent,
): Settings {
  let config = read(sharedFile);
  if (existsSync(localFile)) config = merge(config, read(localFile));

  const problems: string[] = [];
  const known = (value: Json, keys: readonly string[], where: string) => {
    for (const key of Object.keys(value)) {
      if (key !== '$comment' && !keys.includes(key))
        problems.push(`${where}${key} isn't a known setting`);
    }
  };
  const positive = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0;

  known(config, ['roles', 'kill_grace_seconds'], '');
  const grace = config['kill_grace_seconds'] ?? 10;
  if (!positive(grace))
    problems.push('kill_grace_seconds must be a positive number');
  const roles = isObject(config['roles']) ? config['roles'] : {};
  known(roles, ROLES, 'roles.');

  const settings: Partial<Record<Role, RoleSettings>> = {};
  for (const role of ROLES) {
    const entry = roles[role];
    if (!isObject(entry)) {
      problems.push(`roles.${role} is missing`);
      continue;
    }
    known(entry, ['who', 'timeout_minutes', ...AGENTS], `roles.${role}.`);
    const who = entry['who'];
    if (who !== 'same' && who !== 'other')
      problems.push(`roles.${role}.who must be "same" or "other"`);
    const minutes = entry['timeout_minutes'];
    if (!positive(minutes))
      problems.push(`roles.${role}.timeout_minutes must be a positive number`);
    for (const agent of AGENTS) {
      const choice = isObject(entry[agent]) ? entry[agent] : {};
      known(choice, ['model', 'effort'], `roles.${role}.${agent}.`);
      for (const key of ['model', 'effort']) {
        const value = choice[key];
        if (typeof value !== 'string' || !/^\w[\w.:/[\]-]*$/.test(value))
          problems.push(
            `roles.${role}.${agent}.${key} is missing or not a name`,
          );
      }
    }
    const agent = who === 'same' ? me : me === 'claude' ? 'codex' : 'claude';
    const choice = (entry[agent] ?? {}) as { model: string; effort: string };
    settings[role] = {
      agent,
      model: choice.model,
      effort: choice.effort,
      timeoutMs: Number(minutes) * 60_000,
    };
  }
  if (problems.length > 0)
    fail(`the agent settings are wrong:\n- ${problems.join('\n- ')}`);
  return {
    ...(settings as Record<Role, RoleSettings>),
    killGraceMs: Number(grace) * 1000,
  };
}

export const settingsFile = (checkout: string) =>
  join(checkout, '.agents', 'agents.json');
export const localSettingsFile = (checkout: string) =>
  join(checkout, '.agents', 'agents.local.json');
