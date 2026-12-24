import { createServer } from 'node:http';
import type { RequestListener } from 'node:http';
import { once } from 'node:events';

export async function localHttp<T>(
  listener: RequestListener,
  test: (url: URL) => Promise<T>,
) {
  const server = createServer(listener);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Expected a TCP address');
    return await test(new URL(`http://127.0.0.1:${address.port}/`));
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  }
}
