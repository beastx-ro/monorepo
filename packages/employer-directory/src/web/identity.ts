import { readFileSync } from 'node:fs';

export const ROBOTS_TOKEN = 'beastx-employer-directory' as const;

function packageVersion(): string {
  try {
    const text = readFileSync(
      new URL('../../package.json', import.meta.url),
      'utf8',
    );
    const version = (JSON.parse(text) as { version?: unknown }).version;
    return typeof version === 'string' ? version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/** 'beastx-employer-directory/<version> (+https://github.com/beastx-ro/monorepo)' */
export const USER_AGENT = `${ROBOTS_TOKEN}/${packageVersion()} (+https://github.com/beastx-ro/monorepo)`;
