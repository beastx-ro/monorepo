import { expect, test } from 'vitest';
import { cleanAddress } from './addresses.ts';

test.each([
  ['user', 'https://a.example/jobs?user=x&lang=de', 'lang=de'],
  ['UserName', 'https://a.example/jobs?UserName=x&lang=de', 'lang=de'],
  ['login', 'https://a.example/jobs?login=x&lang=de', 'lang=de'],
  ['pass', 'https://a.example/jobs?pass=x&lang=de', 'lang=de'],
  ['passwd', 'https://a.example/jobs?lang=de&passwd=x', 'lang=de'],
  ['PASSWORD', 'https://a.example/jobs?PASSWORD=x&lang=de', 'lang=de'],
  ['pwd', 'https://a.example/jobs?pwd=x', ''],
])('removes the query parameter %s', (_, address, query) => {
  const url = new URL(cleanAddress(address));
  expect(url.search.replace(/^\?/, '')).toBe(query);
});

test('keeps the other query parameters', () => {
  expect(cleanAddress('https://a.example/jobs?company=42&lang=de')).toBe(
    'https://a.example/jobs?company=42&lang=de',
  );
});

test('removes user name and password of the address', () => {
  expect(cleanAddress('https://u:p@a.example/jobs')).toBe(
    'https://a.example/jobs',
  );
});

test('finds an email address with a plus sign before the at sign in a path', () => {
  expect(cleanAddress('https://a.example/x/name+@example.invalid/y')).toBe(
    'https://a.example/x/',
  );
});

test('still removes an email address in a query, where plus means a space', () => {
  expect(cleanAddress('https://a.example/j?mail=a%40b.invalid&q=1')).toBe(
    'https://a.example/j?q=1',
  );
});

test.each([
  ['a+@example.invalid', 'https://a.example/j?email=a+@example.invalid&q=1'],
  ['a name ending in +', 'https://a.example/j?a+@example.invalid=1&q=1'],
  ['encoded', 'https://a.example/j?email=a%2B%40example.invalid&q=1'],
])(
  'removes an email address with + directly before the at sign (%s)',
  (_, address) => {
    expect(cleanAddress(address)).toBe('https://a.example/j?q=1');
  },
);

test.each([
  ['access_token', 'access_token'],
  ['user_password', 'user_password'],
  ['userPassword', 'userPassword'],
  ['apiKey', 'apiKey'],
  ['x-api-key', 'x-api-key'],
  ['accessKey', 'accessKey'],
  ['api.key', 'api.key'],
  ['AUTH', 'AUTH'],
])('removes the login parameter %s', (_, name) => {
  expect(cleanAddress(`https://a.example/j?${name}=x&lang=de`)).toBe(
    'https://a.example/j?lang=de',
  );
});

test('keeps keyword, author, passage and key on their own', () => {
  const address = 'https://a.example/j?keyword=a&author=b&passage=3&key=4';
  expect(cleanAddress(address)).toBe(address);
});

test('removes a parameter that holds an address with login details, also encoded twice', () => {
  const inner = 'https://o.example/cb?access_token=x';
  expect(
    cleanAddress(`https://a.example/j?r=${encodeURIComponent(inner)}&q=1`),
  ).toBe('https://a.example/j?q=1');
  expect(
    cleanAddress(
      `https://a.example/j?r=${encodeURIComponent(encodeURIComponent(inner))}&q=1`,
    ),
  ).toBe('https://a.example/j?q=1');
});

test('cleans the parameters of a fragment and keeps the rest', () => {
  expect(cleanAddress('https://a.example/j#view=list&password=x')).toBe(
    'https://a.example/j#view=list',
  );
  expect(cleanAddress('https://a.example/j#section-2')).toBe(
    'https://a.example/j#section-2',
  );
  expect(cleanAddress('https://a.example/j#a@b.invalid')).toBe(
    'https://a.example/j',
  );
});

function nested(levels: number): string {
  let value = 'https://y.example/?lang=de';
  for (let i = 0; i < levels; i++)
    value = `https://x.example/?u=${encodeURIComponent(value)}`;
  return value;
}

function seconds(run: () => void): number {
  const start = performance.now();
  run();
  return (performance.now() - start) / 1000;
}

test.each([
  [
    'a query of 100,000 characters without an at sign',
    () => `https://x.example/?q=${'a'.repeat(100_000)}`,
  ],
  [
    'a path of 100,000 characters without an at sign',
    () => `https://x.example/${'a'.repeat(100_000)}`,
  ],
  [
    'a path of 100,000 at signs',
    () => `https://x.example/${'@'.repeat(100_000)}`,
  ],
  [
    'a query of 100,000 characters with dots and at signs',
    () => `https://x.example/?q=${'a@.'.repeat(33_000)}`,
  ],
  [
    'a fragment of 100,000 characters',
    () => `https://x.example/#${'a'.repeat(100_000)}`,
  ],
  ['addresses nested 8 levels', () => nested(8)],
  ['addresses nested as deeply as 100,000 characters allow', () => nested(126)],
])('cleans %s in well under a second', (_, make) => {
  const address = make();
  expect(seconds(() => cleanAddress(address))).toBeLessThan(0.5);
});

test('removes a parameter nested too deeply to check', () => {
  const cleaned = cleanAddress(`${nested(126)}&lang=de`);
  expect(cleaned).toContain('lang=de');
  expect(cleaned).not.toContain('u=');
});

test('keeps a redirect address nested a few levels without login details', () => {
  const address = nested(3);
  expect(cleanAddress(address)).toBe(address);
});

test('removes a nested address with login details at its deepest level', () => {
  const inner = encodeURIComponent('https://y.example/?token=1');
  const address = `https://x.example/?u=${encodeURIComponent(`https://z.example/?v=${inner}`)}&lang=de`;
  expect(cleanAddress(address)).toBe('https://x.example/?lang=de');
});

test.each([
  ['a@b.c', true],
  ['a@b.', false],
  ['a@.c', false],
  ['@b.c', false],
  ['a@@b.c', false],
  ['a@@b.c@d.e', true],
  ['a b@c.d', true],
  ['a@b/c.d', false],
  ['x@y@b.c', true],
])('an email address in a path segment: %s is %s', (text, removed) => {
  const cleaned = cleanAddress(`https://a.example/p/${text}/q`);
  expect(cleaned === 'https://a.example/p/').toBe(removed);
});
