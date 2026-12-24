import { expect, test } from 'vitest';
import { DEFAULT_LIMITS, ROBOTS_TOKEN, USER_AGENT } from '../index.ts';
import { databasePerFile, fixture } from '../testing/acceptance.ts';
import {
  careerLink,
  company,
  home,
  offlineGuesses,
  uid,
} from '../testing/fixtures.ts';
import type { FakePage, FakeSite } from '../testing/fake-web.ts';

const db = databasePerFile();
const first = company();
const offline = offlineGuesses('quarzwerk', 'quarzwerk-ag');
const site = (
  pages: Record<string, FakePage>,
  extra: Record<string, FakeSite> = {},
  address = home,
) =>
  fixture(
    db.name,
    [first],
    { ...offline, 'employer.example': { pages }, ...extra },
    [[first.uid!, [address]]],
  );

test('FR-010: production crawl limits and crawler identity match the contract', () => {
  expect(DEFAULT_LIMITS).toEqual({
    minIntervalMs: 1000,
    pageTimeoutMs: 10_000,
    maxPagesPerCompany: 10,
    websitePageBudget: 8,
    maxRedirects: 5,
    maxBodyBytes: 2_000_000,
    maxCrawlDelayMs: 10_000,
  });
  expect(ROBOTS_TOKEN).toBe('beastx-employer-directory');
  expect(USER_AGENT).toMatch(
    /^beastx-employer-directory\/[^ ]+ \(\+https:\/\/github\.com\/beastx-ro\/monorepo\)$/,
  );
});

test('FR-010: uses the crawler User-Agent, applies its robots rules and shares host pacing across companies', async () => {
  const second = company(2);
  const f = fixture(
    db.name,
    [first, second],
    {
      ...offline,
      ...offlineGuesses('felsbogen', 'felsbogen-ag'),
      'employer.example': {
        pages: {
          '/robots.txt': {
            body: 'User-agent: *\nDisallow: /\n\nUser-agent: beastx-employer-directory\nDisallow: /blocked',
          },
          '/': {
            body:
              `${uid} ${second.uid}<a href="/blocked">Contact</a>` + careerLink,
          },
          '/vacancies': { body: 'No openings.' },
        },
      },
    },
    [
      [first.uid!, [home]],
      [second.uid!, [home]],
    ],
  );
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'verified',
      careerOutcome: 'found',
    }),
    expect.objectContaining({
      websiteOutcome: 'verified',
      careerOutcome: 'found',
    }),
  ]);
  expect(
    f.web.requests.filter(({ path }) => path === '/robots.txt'),
  ).toHaveLength(1);
  expect(f.web.requests.map(({ path }) => path)).not.toContain('/blocked');
  expect(
    f.web.requests.filter(({ path }) => path === '/').length,
  ).toBeGreaterThanOrEqual(2);
  for (const [i, request] of f.web.requests.entries()) {
    expect(request.headers['user-agent']).toBe(USER_AGENT);
    if (i)
      expect(request.time - f.web.requests[i - 1].time).toBeGreaterThanOrEqual(
        f.deps.limits.minIntervalMs - 1,
      );
  }
});

test('FR-010: reserves pages for careers and stays within the per-company page budget', async () => {
  const sites = Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => [
      `page${i}.example`,
      {
        pages: {
          '/': { body: i === 7 ? uid + careerLink : 'Unrelated employer' },
          '/vacancies': { body: 'No openings.' },
        },
      },
    ]),
  );
  const f = fixture(db.name, [first], sites, [
    [first.uid!, Object.keys(sites).map((name) => `https://${name}/`)],
  ]);
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'verified',
      careerOutcome: 'found',
    }),
  ]);
  const pages = f.web.requests.filter(({ path }) => path !== '/robots.txt');
  expect(pages.filter(({ path }) => path === '/')).toHaveLength(8);
  expect(pages.length).toBeLessThanOrEqual(10);
});

test('FR-010: stops after the website budget when more unverified pages remain', async () => {
  const sites = Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => [
      `page${i}.example`,
      { pages: { '/': { body: 'Other business' } } },
    ]),
  );
  const f = fixture(db.name, [first], sites, [
    [first.uid!, Object.keys(sites).map((name) => `https://${name}/`)],
  ]);
  expect(await f.complete()).toEqual([
    expect.objectContaining({ websiteOutcome: 'unverified' }),
  ]);
  expect(
    f.web.requests.filter(({ path }) => path !== '/robots.txt'),
  ).toHaveLength(8);
});

test('FR-010: a redirect chain has one timeout budget', async () => {
  const f = site({
    '/': { delayMs: 130, status: 302, headers: { location: '/next' } },
    '/next': { delayMs: 130, body: uid },
  });
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'failed',
      websiteReason: 'timeout',
    }),
  ]);
  expect(f.web.requests.map(({ path }) => path)).toContain('/next');
});

test.each([401, 403, 404, 429, 503])(
  'FR-010: interprets robots.txt status %i separately from the home response',
  async (status) => {
    const f = site({ '/robots.txt': { status }, '/': { body: uid } });
    const available = status !== 429 && status !== 503;
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        websiteOutcome: available ? 'verified' : 'failed',
        websiteReason: available ? null : 'robots-unavailable',
      }),
    ]);
    expect(f.web.requests.map(({ path }) => path)).toEqual(
      available ? ['/robots.txt', '/'] : ['/robots.txt'],
    );
  },
);

test('FR-010: refused robots connections fall back to HTTP once, then treat the host as unreachable', async () => {
  const f = site({ '/robots.txt': { error: 'refused' } });
  expect(await f.complete()).toEqual([
    expect.objectContaining({ websiteOutcome: 'not-found' }),
  ]);
  expect(f.web.requests.map(({ path, scheme }) => [path, scheme])).toEqual([
    ['/robots.txt', 'https:'],
    ['/robots.txt', 'http:'],
  ]);
});

test('FR-014: database rows contain no page content, personal details or login details from a website', async () => {
  const marker = 'Fixture Page Content 73B';
  const person = 'Fictitia Exampleperson';
  const mail = 'fixture-person@example.invalid';
  const sensitive = `https://synthetic-login:synthetic-password@employer.example/?contact=${encodeURIComponent(mail)}&keep=yes`;
  const f = site(
    {
      '/': {
        body: `${uid} ${marker} ${person} ${mail}<a href="https://employer.example/vacancies?keep=yes&recipient=${encodeURIComponent(mail)}">Careers</a>`,
      },
      '/vacancies': { body: 'No open positions.' },
    },
    {},
    sensitive,
  );
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      website: home + '?keep=yes',
      careerPage: home + 'vacancies?keep=yes',
    }),
  ]);
  const client = await db.connect();
  try {
    const { rows } = await client.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(c)) FROM companies c) AS companies,
      (SELECT jsonb_agg(to_jsonb(w)) FROM website_results w) AS websites,
      (SELECT jsonb_agg(to_jsonb(k)) FROM career_results k) AS careers,
      (SELECT jsonb_agg(to_jsonb(r)) FROM runs r) AS runs,
      (SELECT jsonb_agg(to_jsonb(m)) FROM schema_migrations m) AS migrations`);
    for (const text of [
      marker,
      person,
      mail,
      encodeURIComponent(mail),
      'synthetic-login',
      'synthetic-password',
    ]) {
      expect(JSON.stringify(rows)).not.toContain(text);
    }
  } finally {
    await client.end();
  }
});

const secret = 'Syn7hetic-Secret-91';
const mail = 'first.last@example.invalid';
const encodedAddress = (query: string) =>
  encodeURIComponent(`https://other.example/callback?${query}`);

// [description, address of the website, query kept, fragment kept]
const loginDetails: [string, string, string, string][] = [
  [
    'compound names with a separator',
    `?access_token=${secret}&user_password=${secret}&client_secret=${secret}&keyword=boots&lang=de`,
    '?keyword=boots&lang=de',
    '',
  ],
  [
    'camel case names and other spellings',
    `?userPassword=${secret}&apiKey=${secret}&x-api-key=${secret}&accessKey=${secret}&authToken=${secret}&PASSWORD=${secret}&author=ann&passage=3`,
    '?author=ann&passage=3',
    '',
  ],
  [
    'an address with login details inside a parameter',
    `?redirect=${encodedAddress(`access_token=${secret}&x=1`)}&lang=de`,
    '?lang=de',
    '',
  ],
  [
    'an address with login details inside a parameter, encoded twice',
    `?redirect=${encodeURIComponent(encodedAddress(`password=${secret}`))}&lang=de`,
    '?lang=de',
    '',
  ],
  ['parameters in the fragment', '', '', `#access_token=${secret}&view=list`],
  [
    'an address with login details in a parameter of the fragment',
    '',
    '',
    `#next=${encodedAddress(`token=${secret}`)}&view=list`,
  ],
  [
    'an email address with + before the @ as written',
    `?contact=first+last@example.invalid&lang=de`,
    '?lang=de',
    '',
  ],
  [
    'an email address with + before the @, encoded',
    `?contact=first%2Blast%40example.invalid&lang=de`,
    '?lang=de',
    '',
  ],
  [
    'an email address in the name of a parameter',
    `?first+last@example.invalid=1&lang=de`,
    '?lang=de',
    '',
  ],
];

test.each(loginDetails)(
  'FR-014: stores no login details or email addresses of %s',
  async (_what, query, keptQuery, fragment) => {
    const f = site(
      {
        '/': { body: uid },
      },
      {},
      `${home}${query}${fragment}`,
    );
    const [record] = await f.complete();
    const website = new URL(record.website!);
    expect(website.origin + website.pathname).toBe(home);
    expect(website.search).toBe(keptQuery);
    if (fragment) {
      expect(website.hash).toContain('view=list');
    }
    const client = await db.connect();
    try {
      const { rows } = await client.query(`SELECT
        (SELECT jsonb_agg(to_jsonb(c)) FROM companies c) AS companies,
        (SELECT jsonb_agg(to_jsonb(w)) FROM website_results w) AS websites,
        (SELECT jsonb_agg(to_jsonb(k)) FROM career_results k) AS careers`);
      const stored = JSON.stringify(rows);
      for (const text of [
        secret,
        mail,
        'first+last',
        'first%2Blast',
        'first last',
      ])
        expect(stored).not.toContain(text);
      expect(stored).not.toMatch(/access_token|user_?password|api_?key/i);
    } finally {
      await client.end();
    }
  },
);

test('FR-014: keeps harmless parameters such as keyword, author and lang on a career page, and removes login details from it', async () => {
  const f = site({
    '/': {
      body: `${uid}<a href="/vacancies?keyword=boots&access_token=${secret}&author=ann&lang=de#view=list&user_password=${secret}">Careers</a>`,
    },
    '/vacancies': { body: 'No open positions.' },
  });
  const [record] = await f.complete();
  const career = new URL(record.careerPage!);
  expect(career.pathname).toBe('/vacancies');
  expect(career.search).toBe('?keyword=boots&author=ann&lang=de');
  expect(career.hash).toBe('#view=list');
});

test('FR-015: reports done, left and failed during a run and in its final progress line', async () => {
  const f = fixture(
    db.name,
    [first, company(2)],
    {
      ...offline,
      ...offlineGuesses('felsbogen', 'felsbogen-ag'),
      'employer.example': { pages: { '/': { status: 503, delayMs: 80 } } },
    },
    [[first.uid!, [home]]],
  );
  await f.complete();
  const progress = f.stderr.join('\n');
  expect(progress).toMatch(
    /SH: reading the register[\s\S]+SH: 2 companies in the register: 2 new, 0 changed, 0 no longer registered, 0 in liquidation[\s\S]+SH: checking 2 companies[\s\S]+SH: 1 done, 1 left, [01] failed[\s\S]+SH: finished: 2 done, 0 left, 1 failed/,
  );
});
