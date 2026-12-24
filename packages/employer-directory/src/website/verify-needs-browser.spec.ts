import { expect, test } from 'vitest';
import { parseHtml } from '../web/html.ts';
import type { CrawlSession } from '../web/crawler.ts';
import { verifyWebsite } from './verify.ts';

const company = {
  registerId: '1',
  uid: 'CHE123456789',
  legalName: 'Quarzwerk AG',
  street: 'Musterweg 7',
  postcode: '8200',
};
const address = 'https://quarzwerk.example/';

function session(html: string): CrawlSession {
  return {
    visited: [],
    async page(url) {
      return { url, html, page: parseHtml(html, url) };
    },
  };
}
const candidates = [{ address, source: 'guess' as const }];
const script = '<script src="/app.js"></script>';

test('a sparse script page that shows the UID is verified', async () => {
  const { check } = await verifyWebsite(
    company,
    candidates,
    session(`<body>CHE-123.456.789 ${script}</body>`),
    8,
  );
  expect(check).toMatchObject({ outcome: 'verified', evidenceRule: 'uid' });
});

test('a sparse script page with the name and postcode is verified', async () => {
  const { check } = await verifyWebsite(
    company,
    candidates,
    session(`<body>Quarzwerk AG, 8200 Schaffhausen ${script}</body>`),
    8,
  );
  expect(check).toMatchObject({ outcome: 'verified' });
});

test('a sparse script page without identity stays needs-browser', async () => {
  const { check } = await verifyWebsite(
    company,
    candidates,
    session(`<body>Welcome ${script}</body>`),
    8,
  );
  expect(check).toMatchObject({ outcome: 'needs-browser' });
});
