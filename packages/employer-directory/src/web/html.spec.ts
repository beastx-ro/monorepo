import { expect, test } from 'vitest';
import { parseHtml } from './html.ts';

const at = 'https://a.example/';

test('the title is not visible text and does not stick to the body', () => {
  expect(
    parseHtml('<title>Home</title><body>CHE-000.000.071</body>', at).text,
  ).toBe('CHE-000.000.071');
});

test.each([
  '<div hidden>CHE-000.000.071</div>',
  '<div style="display:none">CHE-000.000.071</div>',
  '<div style="color: red; DISPLAY : none !important">CHE-000.000.071</div>',
  '<p style="visibility:hidden;">CHE-000.000.071</p>',
])('leaves out hidden text: %s', (html) => {
  expect(parseHtml(`<p>Shown</p>${html}`, at).text).toBe('Shown');
});

test('keeps text that only looks similar to hidden', () => {
  expect(
    parseHtml(
      '<div style="display:block">A</div><p style="color:red">B</p>',
      at,
    ).text,
  ).toBe('A B');
});

test('ignores links, iframes and scripts that exist only in a template', () => {
  const page = parseHtml(
    '<template><a href="/karriere">Karriere</a><iframe src="/f"></iframe><script src="/s.js"></script></template><a href="/x">X</a>',
    at,
  );
  expect(page.links.map((link) => link.href)).toEqual([at + 'x']);
  expect(page.iframes).toEqual([]);
  expect(page.scripts).toEqual([]);
  expect(page.hasScript).toBe(false);
});
