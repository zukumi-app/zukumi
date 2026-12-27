import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readBody } from './read-body.ts';

const limits = { bytes: 10, milliseconds: 60_000 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
});

it('with a body in several parts should return it as a whole', async () => {
  const body = new PassThrough();
  const reading = readBody(body, limits);
  body.write('Saw');
  body.end('dust');

  const read = await reading;

  expect(read.toString()).toBe('Sawdust');
  expect(vi.getTimerCount()).toBe(0);
});

it('B8: with more bytes than allowed should refuse the body and leave the connection open', async () => {
  const body = new PassThrough();
  const reading = readBody(body, limits);
  body.write('More than ten');

  await expect(reading).rejects.toMatchObject({ code: 'payload_too_large' });

  expect(body.destroyed).toBe(false);
});

it('B8: with a body that only trickles in should give up after the whole time', async () => {
  const body = new PassThrough();
  const reading = readBody(body, limits);
  const outcome = expect(reading).rejects.toMatchObject({ code: 'unavailable' });
  for (let part = 0; part < 3; part += 1) {
    body.write('.');
    await vi.advanceTimersByTimeAsync(20_000);
  }

  await outcome;

  expect(body.destroyed).toBe(false);
});

it('with a body that breaks off should blame the request', async () => {
  const body = new PassThrough();
  const reading = readBody(body, limits);
  body.destroy(new Error('aborted'));

  await expect(reading).rejects.toMatchObject({ code: 'invalid_request' });
});
