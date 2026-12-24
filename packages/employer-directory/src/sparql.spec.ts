import type { ServerResponse } from 'node:http';
import { performance } from 'node:perf_hooks';
import { expect, test } from 'vitest';
import { httpSparqlTransport, USER_AGENT } from './index.ts';
import { localHttp } from './testing/local-http.ts';
import { bindings, literal } from './testing/sparql-fixtures.ts';

const query = 'SELECT ?count WHERE { VALUES ?count { 1 } }';
const result = bindings({ count: literal('1') });

test('POSTs the SPARQL query and requests JSON results with the crawler User-Agent', async () => {
  let observed:
    | {
        method?: string;
        contentType?: string;
        accept?: string;
        agent?: string;
        body: string;
      }
    | undefined;
  await localHttp(
    (req, res) => {
      let body = '';
      req.setEncoding('utf8').on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        observed = {
          method: req.method,
          contentType: req.headers['content-type'],
          accept: req.headers.accept,
          agent: req.headers['user-agent'],
          body,
        };
        res
          .writeHead(200, { 'content-type': 'application/sparql-results+json' })
          .end(JSON.stringify(result));
      });
    },
    async (endpoint) => {
      expect(await httpSparqlTransport()(endpoint.href, query)).toEqual(result);
      expect(observed).toMatchObject({
        method: 'POST',
        accept: 'application/sparql-results+json',
        agent: USER_AGENT,
      });
      const sent = observed?.contentType?.startsWith(
        'application/x-www-form-urlencoded',
      )
        ? new URLSearchParams(observed.body).get('query')
        : observed?.body;
      expect(sent).toBe(query);
    },
  );
});

test('retries transient HTTP errors at most three attempts with 2 s and 4 s pauses', async () => {
  const times: number[] = [];
  await localHttp(
    (_req, res) => {
      times.push(performance.now());
      if (times.length < 3) res.writeHead(503).end();
      else
        res
          .writeHead(200, { 'content-type': 'application/sparql-results+json' })
          .end(JSON.stringify(result));
    },
    async (endpoint) => {
      expect(
        await httpSparqlTransport({ userAgent: 'fixture-agent' })(
          endpoint.href,
          query,
        ),
      ).toEqual(result);
      expect(times).toHaveLength(3);
      expect(times[1] - times[0]).toBeGreaterThanOrEqual(1950);
      expect(times[2] - times[1]).toBeGreaterThanOrEqual(3950);
    },
  );
});

const whole = JSON.stringify(result);
const cutOff: [string, (res: ServerResponse) => void][] = [
  [
    'ends in the middle of the JSON',
    (res) =>
      res
        .writeHead(200, { 'content-type': 'application/sparql-results+json' })
        .end(whole.slice(0, Math.floor(whole.length / 2))),
  ],
  [
    'is cut off by a closed connection',
    (res) => {
      res.writeHead(200, {
        'content-type': 'application/sparql-results+json',
        'content-length': String(whole.length),
      });
      res.write(whole.slice(0, Math.floor(whole.length / 2)));
      setImmediate(() => res.destroy());
    },
  ],
];

test.each(cutOff)(
  'tries an answer again when it %s, then returns the complete one',
  async (_what, cut) => {
    const times: number[] = [];
    await localHttp(
      (_req, res) => {
        times.push(performance.now());
        if (times.length < 2) cut(res);
        else
          res
            .writeHead(200, {
              'content-type': 'application/sparql-results+json',
            })
            .end(whole);
      },
      async (endpoint) => {
        expect(await httpSparqlTransport()(endpoint.href, query)).toEqual(
          result,
        );
        expect(times).toHaveLength(2);
        expect(times[1] - times[0]).toBeGreaterThanOrEqual(1950);
      },
    );
  },
);

test('gives up after three cut-off answers', async () => {
  let requests = 0;
  await localHttp(
    (_req, res) => {
      requests++;
      cutOff[0][1](res);
    },
    async (endpoint) => {
      await expect(
        httpSparqlTransport()(endpoint.href, query),
      ).rejects.toThrow();
      expect(requests).toBe(3);
    },
  );
});

test('throws on HTTP errors and exhausts the retry budget for a persistent service error', async () => {
  let requests = 0;
  await localHttp(
    (_req, res) => {
      requests++;
      res.writeHead(503).end();
    },
    async (endpoint) => {
      await expect(httpSparqlTransport()(endpoint.href, query)).rejects.toThrow(
        /503/,
      );
      expect(requests).toBe(3);
    },
  );
});

test('times out when the endpoint never responds', async () => {
  await localHttp(
    () => undefined,
    async (endpoint) => {
      await expect(
        httpSparqlTransport({ timeoutMs: 60 })(endpoint.href, query),
      ).rejects.toThrow(/tim(?:eout|ed out)/i);
    },
  );
});

test('cancels an active SPARQL request with AbortError', async () => {
  const controller = new AbortController();
  await localHttp(
    () => controller.abort(),
    async (endpoint) => {
      await expect(
        httpSparqlTransport()(endpoint.href, query, controller.signal),
      ).rejects.toMatchObject({ name: 'AbortError' });
    },
  );
});
