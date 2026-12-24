import { gzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { createNodeNetwork } from '../index.ts';
import { localHttp } from '../testing/local-http.ts';

test('sends a GET to the pinned address with the URL Host, then decompresses its body', async () => {
  let request: unknown;
  await localHttp(
    (req, res) => {
      request = [
        req.method,
        req.url,
        req.headers.host,
        req.headers['user-agent'],
      ];
      res.writeHead(200, {
        'Content-Encoding': 'gzip',
        'Content-Type': 'text/html',
      });
      res.end(gzipSync('Fixture body'));
    },
    async (url) => {
      url.hostname = 'pinned.invalid';
      url.pathname = '/fixture';
      const response = await createNodeNetwork().get({
        url,
        address: '127.0.0.1',
        headers: { 'user-agent': 'fixture-agent' },
        signal: new AbortController().signal,
        maxBytes: 100,
      });
      expect(request).toEqual(['GET', '/fixture', url.host, 'fixture-agent']);
      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toBe('text/html');
      expect(new TextDecoder().decode(response.body)).toBe('Fixture body');
    },
  );
});

test('returns a redirect response without requesting its destination', async () => {
  const paths: string[] = [];
  await localHttp(
    (req, res) => {
      paths.push(req.url ?? '');
      res.writeHead(302, { Location: '/other' }).end();
    },
    async (url) => {
      const response = await createNodeNetwork().get({
        url,
        address: '127.0.0.1',
        headers: {},
        signal: new AbortController().signal,
        maxBytes: 100,
      });
      expect(response.status).toBe(302);
      expect(response.headers.location).toBe('/other');
      expect(paths).toEqual(['/']);
    },
  );
});

test('rejects bodies that exceed the decompressed byte limit', async () => {
  await localHttp(
    (_req, res) => {
      res
        .writeHead(200, { 'Content-Encoding': 'gzip' })
        .end(gzipSync('x'.repeat(500)));
    },
    async (url) => {
      await expect(
        createNodeNetwork().get({
          url,
          address: '127.0.0.1',
          headers: {},
          signal: new AbortController().signal,
          maxBytes: 40,
        }),
      ).rejects.toMatchObject({ kind: 'too-large' });
    },
  );
});

test('aborts an in-flight request', async () => {
  const controller = new AbortController();
  await localHttp(
    () => controller.abort(),
    async (url) => {
      await expect(
        createNodeNetwork().get({
          url,
          address: '127.0.0.1',
          headers: {},
          signal: controller.signal,
          maxBytes: 100,
        }),
      ).rejects.toMatchObject({ name: 'AbortError' });
    },
  );
});
