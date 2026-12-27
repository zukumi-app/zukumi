import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { discardRest } from './discard-rest.ts';
import { readBody } from './read-body.ts';

const limits = { bytes: 10, milliseconds: 3_000 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
});

it('B8: with a small rest should read it to the end', async () => {
  const body = new PassThrough();
  const discarding = discardRest(body, limits);
  body.write('Saw');
  body.end('dust');

  expect(await discarding).toBe(true);

  expect(body.readableEnded).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it('B8: with everything read already should have nothing to do', async () => {
  const body = new PassThrough();
  body.end('Sawdust');
  await readBody(body, limits);

  expect(await discardRest(body, limits)).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it('B8: with a larger rest than allowed should give up', async () => {
  const body = new PassThrough();
  const discarding = discardRest(body, limits);
  body.write('More than ten');

  expect(await discarding).toBe(false);

  expect(vi.getTimerCount()).toBe(0);
  expect(body.listenerCount('data')).toBe(0);
});

it('B8: with a rest that only trickles in should give up after the whole time', async () => {
  const body = new PassThrough();
  const discarding = discardRest(body, limits);
  for (let part = 0; part < 3; part += 1) {
    body.write('.');
    await vi.advanceTimersByTimeAsync(1_000);
  }

  expect(await discarding).toBe(false);
});

it('B8: with a sender that goes away should not wait any longer', async () => {
  const body = new PassThrough();
  const discarding = discardRest(body, limits);
  body.destroy();

  expect(await discarding).toBe(false);

  expect(await discardRest(body, limits)).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it('B8: with a body refused in the middle should read the rest', async () => {
  const body = new PassThrough();
  const reading = readBody(body, limits);
  body.write('More than ten');
  await expect(reading).rejects.toMatchObject({ code: 'payload_too_large' });
  const discarding = discardRest(body, limits);

  body.end('rest');

  expect(await discarding).toBe(true);
});

it('B8: with a body that was too slow should read the rest once more of it comes', async () => {
  const body = new PassThrough();
  const reading = readBody(body, { bytes: 100, milliseconds: 1_000 });
  const outcome = expect(reading).rejects.toMatchObject({ code: 'unavailable' });
  body.write('.');
  await vi.advanceTimersByTimeAsync(1_000);
  await outcome;
  const discarding = discardRest(body, limits);

  body.write('.');
  body.end('rest');

  expect(await discarding).toBe(true);
});
