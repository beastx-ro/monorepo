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
