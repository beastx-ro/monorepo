import { request as httpRequest } from 'node:http';
import type { IncomingMessage, RequestOptions } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { NetworkError } from './network.ts';
import type { Network, NetworkRequest, NetworkResponse } from './network.ts';

function abortError(): DOMException {
  return new DOMException('The operation was aborted', 'AbortError');
}

const TLS_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'HOSTNAME_MISMATCH',
  'EPROTO',
]);

function mapError(error: unknown): Error {
  if (error instanceof NetworkError) return error;
  const code = (error as { code?: string } | null)?.code ?? '';
  const message = error instanceof Error ? error.message : String(error);
  if ((error as { name?: string } | null)?.name === 'AbortError')
    return error as Error;
  if (
    code === 'ECONNREFUSED' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH'
  )
    return new NetworkError('refused', message);
  if (
    code.startsWith('ERR_TLS') ||
    code.startsWith('ERR_SSL') ||
    TLS_CODES.has(code) ||
    /certificate|tls|ssl/i.test(message)
  )
    return new NetworkError('tls', message);
  return new NetworkError('reset', message);
}

function decoderFor(encoding: string | undefined) {
  switch (encoding?.trim().toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return createGunzip();
    case 'deflate':
      return createInflate();
    case 'br':
      return createBrotliDecompress();
    default:
      return null;
  }
}

function plainHeaders(response: IncomingMessage): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(response.headers)) {
    if (value === undefined) continue;
    headers[name.toLowerCase()] = Array.isArray(value)
      ? value.join(', ')
      : value;
  }
  return headers;
}

async function readBody(
  stream: Readable,
  maxBytes: number,
): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes)
      throw new NetworkError('too-large', `body over ${maxBytes} bytes`);
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function get(request: NetworkRequest): Promise<NetworkResponse> {
  const { url, address, headers, signal, maxBytes } = request;
  return new Promise<NetworkResponse>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const secure = url.protocol === 'https:';
    const family = isIP(address) === 6 ? 6 : 4;
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const options: RequestOptions = {
      method: 'GET',
      host: hostname,
      port: url.port || (secure ? 443 : 80),
      path: url.pathname + url.search,
      agent: false as const,
      headers: {
        'accept-encoding': 'gzip, deflate, br',
        ...headers,
        host: url.host,
      },
      lookup: ((
        _name: string,
        lookupOptions: { all?: boolean },
        callback: (...args: unknown[]) => void,
      ) => {
        if (lookupOptions?.all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      }) as RequestOptions['lookup'],
      ...(secure && isIP(hostname) === 0 ? { servername: hostname } : {}),
    };
    const req = (secure ? httpsRequest : httpRequest)(options);
    const fail = (error: unknown) => {
      req.destroy();
      reject(signal.aborted ? abortError() : mapError(error));
    };
    const onAbort = () => fail(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    const done = () => signal.removeEventListener('abort', onAbort);
    req.on('error', (error) => {
      done();
      fail(error);
    });
    req.on('response', (response) => {
      const length = Number(response.headers['content-length']);
      const decoder = decoderFor(response.headers['content-encoding']);
      if (!decoder && Number.isFinite(length) && length > maxBytes) {
        done();
        fail(new NetworkError('too-large', `body over ${maxBytes} bytes`));
        return;
      }
      response.on('error', (error) => decoder?.destroy(error));
      const source: Readable = decoder ? response.pipe(decoder) : response;
      readBody(source, maxBytes).then(
        (body) => {
          done();
          resolve({
            status: response.statusCode ?? 0,
            headers: plainHeaders(response),
            body,
          });
          req.destroy();
        },
        (error) => {
          done();
          fail(error);
        },
      );
    });
    req.end();
  });
}

async function lookup(
  hostname: string,
  signal: AbortSignal,
): Promise<string[]> {
  signal.throwIfAborted();
  const literal = hostname.replace(/^\[|\]$/g, '');
  if (isIP(literal) !== 0) return [literal];
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(abortError()), {
      once: true,
    });
  });
  try {
    const results = await Promise.race([
      dnsLookup(hostname, { all: true, verbatim: true }),
      aborted,
    ]);
    return [...new Set(results.map((result) => result.address))];
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'ENOENT')
      return [];
    throw error;
  }
}

export function createNodeNetwork(): Network {
  return { lookup, get };
}
