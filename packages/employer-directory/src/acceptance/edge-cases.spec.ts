import { expect, test } from 'vitest';
import {
  CANTONS,
  parseCanton,
  RegisterError,
  WebsiteDirectoryError,
} from '../index.ts';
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
const employer = company();
const codes =
  'AG AI AR BE BL BS FR GE GL GR JU LU NE NW OW SG SH SO SZ TG TI UR VD VS ZG ZH'.split(
    ' ',
  );
const guesses = offlineGuesses('quarzwerk', 'quarzwerk-ag');
const verified = { '/': { body: uid } };
const robots = 'User-agent: beastx-employer-directory\nDisallow: ';

function edge(
  pages: Record<string, FakePage>,
  sites: Record<string, FakeSite> = {},
) {
  return fixture(
    db.name,
    [employer],
    { ...guesses, 'employer.example': { pages }, ...sites },
    [[employer.uid!, [home]]],
  );
}

test('Edge: lists all valid canton codes in order', () => {
  expect(CANTONS.map(({ code }) => code)).toEqual(codes);
  expect(CANTONS.find(({ code }) => code === 'SH')).toEqual({
    code: 'SH',
    name: 'Schaffhausen',
  });
});

test('Edge: parses valid codes case-insensitively and rejects unknown codes', () => {
  expect(codes.map((code) => parseCanton(code.toLowerCase()))).toEqual(codes);
  expect(parseCanton('XY')).toBeNull();
  expect(parseCanton('')).toBeNull();
});

test.each([
  {
    args: ['run', 'XY'],
    code: 2,
    output: `Unknown canton "XY". Valid cantons: ${codes.join(', ')}`,
  },
  {
    args: ['summary', 'XY'],
    code: 2,
    output: `Unknown canton "XY". Valid cantons: ${codes.join(', ')}`,
  },
  { args: [], code: 2, output: '' },
  { args: ['summary'], code: 2, output: '' },
  { args: ['other'], code: 2, output: '' },
  { args: ['run', 'SH', '--bogus'], code: 2, output: '' },
  { args: ['--help'], code: 0, output: '' },
])(
  'Edge: validates arguments $args before opening a database or requesting data',
  async ({ args, code, output }) => {
    const f = edge({});
    expect(await f.run(args)).toBe(code);
    if (output) expect(f.stderr.join('\n').trim()).toBe(output);
    if (!args.length || args.includes('--help'))
      expect(f.stdout.join('\n')).toMatch(/usage/i);
    expect(await db.exists()).toBe(false);
    expect(f.register.state.calls).toBe(0);
    expect(f.directory.state.calls).toBe(0);
    expect(f.web.lookups).toEqual([]);
    expect(f.web.requests).toEqual([]);
  },
);

test.each([
  ['unreachable register', 'register unreachable (fixture offline)'],
  ['incomplete register', 'register list incomplete (1 of 2 companies)'],
  ['unreachable Wikidata', 'Wikidata unreachable (fixture offline)'],
])(
  'Edge: %s stops the run before changing existing companies',
  async (condition, message) => {
    const f = edge(verified);
    const previous = await f.complete();
    f.register.state.companies = [company(2)];
    if (condition === 'unreachable register')
      f.register.state.error = new RegisterError(
        'unreachable',
        'fixture offline',
      );
    if (condition === 'incomplete register')
      f.register.state.error = new RegisterError(
        'incomplete',
        'fixture incomplete',
        { expected: 2, received: 1 },
      );
    if (condition === 'unreachable Wikidata')
      f.directory.state.error = new WebsiteDirectoryError('fixture offline');
    f.web.requests.length = 0;
    expect(await f.run()).toBe(1);
    expect(f.stderr.join('\n')).toContain('SH: stopped: ' + message);
    expect(await f.records()).toEqual(previous);
    expect(f.web.requests).toEqual([]);
  },
);

test.each([
  [
    'direct',
    home,
    { 'employer.example': { addresses: ['93.184.216.34', '127.0.0.1'] } },
  ],
  ['redirect', home, { 'local.example': { addresses: ['192.168.0.10'] } }],
  ['literal', 'https://[::1]/', {}],
] satisfies [string, string, Record<string, FakeSite>][])(
  'Edge: refuses a %s private/local address before sending any request to it',
  async (mode, address, sites) => {
    const f = fixture(
      db.name,
      [employer],
      {
        ...guesses,
        'employer.example': {
          pages: {
            '/': {
              status: 302,
              headers: { location: 'https://local.example/' },
            },
          },
        },
        ...sites,
      },
      [[employer.uid!, [address]]],
    );
    expect(await f.complete()).toEqual([
      expect.objectContaining({ website: null, websiteOutcome: 'not-found' }),
    ]);
    expect(f.web.requests.map(({ host }) => host)).toEqual(
      mode === 'redirect' ? ['employer.example', 'employer.example'] : [],
    );
    if (mode === 'literal') expect(f.web.lookups).not.toContain('[::1]');
  },
);

test.each([
  ['timeout', { hang: true }],
  ['server-error', { status: 502 }],
] satisfies [string, FakePage][])(
  'Edge: records website %s and continues with the other company',
  async (reason, page) => {
    const f = fixture(
      db.name,
      [employer, company(2)],
      {
        ...guesses,
        ...offlineGuesses('felsbogen', 'felsbogen-ag'),
        'employer.example': { pages: { '/': page } },
      },
      [[employer.uid!, [home]]],
    );
    expect(await f.complete()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          registerId: '1',
          websiteOutcome: 'failed',
          websiteReason: reason,
        }),
        expect.objectContaining({
          registerId: '2',
          websiteOutcome: 'not-found',
        }),
      ]),
    );
  },
);

test.each([
  [
    'robots.txt',
    { '/robots.txt': { body: robots + '/' }, ...verified },
    'robots',
  ],
  ['forbidden response', { '/': { status: 403 } }, 'http-403'],
  [
    'excessive crawl-delay',
    { '/robots.txt': { body: 'User-agent: *\nCrawl-delay: 11' }, ...verified },
    'crawl-delay',
  ],
] satisfies [string, Record<string, FakePage>, string][])(
  'Edge: stores not allowed when blocked by %s',
  async (_kind, pages, reason) => {
    const f = edge(pages);
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        websiteOutcome: 'not-allowed',
        websiteReason: reason,
        website: null,
      }),
    ]);
    expect(f.web.requests.map(({ path }) => path)).toEqual(
      reason === 'http-403' ? ['/robots.txt', '/'] : ['/robots.txt'],
    );
  },
);

test('Edge: a script-dependent website needs a browser', async () => {
  const f = edge({
    '/': { body: '<div id="root"></div><script src="/app.js"></script>' },
  });
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      websiteOutcome: 'needs-browser',
      websiteReason: 'little-content',
    }),
  ]);
});

test.each(['parked.example', 'local.ch', 'linkedin.com'])(
  'Edge: %s cannot be verified even when the page shows a matching UID',
  async (host) => {
    const f = edge(
      {
        '/': { status: 302, headers: { location: `https://${host}/` } },
      },
      {
        [host]: {
          pages: {
            '/': {
              body:
                host === 'parked.example'
                  ? uid + ' This domain is for sale'
                  : uid,
            },
          },
        },
      },
    );
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        websiteOutcome: 'not-found',
        website: null,
        websiteReason: 'excluded-site',
      }),
    ]);
  },
);

test('Edge: a shared site is verified for its owner and stored as a group website for its subsidiary', async () => {
  const subsidiary = company(2);
  const f = fixture(
    db.name,
    [employer, subsidiary],
    {
      ...guesses,
      ...offlineGuesses('felsbogen', 'felsbogen-ag'),
      'employer.example': {
        pages: {
          '/': {
            body: `${uid} · ${subsidiary.legalName} · ${subsidiary.postcode}`,
          },
        },
      },
    },
    [
      [employer.uid!, [home]],
      [subsidiary.uid!, [home]],
    ],
  );
  expect(await f.complete()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        registerId: '1',
        websiteOutcome: 'verified',
        website: home,
      }),
      expect.objectContaining({
        registerId: '2',
        websiteOutcome: 'group',
        website: home,
        websiteEvidenceRule: 'name-and-postcode-other-uid',
      }),
    ]),
  );
});

test('Edge: a robots-blocked career link keeps its address and platform without visiting the page', async () => {
  const address = 'https://fixture.lever.co/open';
  const f = edge(
    { '/': { body: uid + `<a href="${address}">Careers</a>` } },
    {
      'fixture.lever.co': {
        pages: { '/robots.txt': { body: robots + '/open' } },
      },
    },
  );
  expect(await f.complete()).toEqual([
    expect.objectContaining({
      careerOutcome: 'not-allowed',
      careerPage: address,
      careerPlatform: 'lever',
    }),
  ]);
  expect(
    f.web.requests
      .filter(({ host }) => host === 'fixture.lever.co')
      .map(({ path }) => path),
  ).toEqual(['/robots.txt']);
});

test.each([
  [
    'needs-browser',
    { body: '<script src="/app.js"></script>' },
    'little-content',
  ],
  ['failed', { hang: true }, 'timeout'],
] satisfies [string, FakePage, string][])(
  'Edge: stores a career page outcome of %s with its reason',
  async (outcome, page, reason) => {
    const f = edge({ '/': { body: uid + careerLink }, '/vacancies': page });
    expect(await f.complete()).toEqual([
      expect.objectContaining({
        websiteOutcome: 'verified',
        careerOutcome: outcome,
        careerReason: reason,
      }),
    ]);
  },
);
