import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, test } from 'vitest';
import { HostLimiter } from './limiter.ts';

test('requests of one host are at least the interval apart, even when sent late', async () => {
  const limiter = new HostLimiter();
  const signal = new AbortController().signal;
  const sent: number[] = [];
  await Promise.all(
    [0, 1, 2, 3].map(async () => {
      const done = await limiter.acquire('host', 20, signal);
      await sleep(Math.random() * 8);
      sent.push(performance.now());
      await sleep(Math.random() * 8);
      done();
    }),
  );
  for (let i = 1; i < sent.length; i++)
    expect(sent[i] - sent[i - 1]).toBeGreaterThanOrEqual(20);
});

test('an aborted wait gives the turn to the next caller', async () => {
  const limiter = new HostLimiter();
  const done = await limiter.acquire('host', 5, new AbortController().signal);
  const controller = new AbortController();
  const aborted = limiter.acquire('host', 5, controller.signal);
  const next = limiter.acquire('host', 5, new AbortController().signal);
  controller.abort();
  done();
  await expect(aborted).rejects.toBeDefined();
  (await next)();
});
