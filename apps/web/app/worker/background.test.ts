import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { inBackground } from './background';
import type { Answer, Handlers } from './protocol';
import { fakeWorker } from './test-support';

interface TestJobs {
  readonly double: { takes: string; takesItem: number; gives: string; givesItem: number };
  readonly wait: { takes: null; takesItem: never; gives: null; givesItem: never };
}

const reported = vi.fn<(error: unknown) => void>();
const handlers: Handlers<TestJobs> = {
  double: ({ content, items }, report) => {
    if (content === '') throw new RangeError('Nothing to do');
    report(0.5);
    return { content: content.repeat(2), items: items.map((item) => 2 * item) };
  },
  wait: () => Promise.withResolvers<{ content: null; items: [] }>().promise,
};
const nowhere = async (): Promise<Handlers<TestJobs>> =>
  Promise.reject(new Error('The page must not do it'));

beforeEach(() => {
  vi.stubGlobal('reportError', reported);
});
afterEach(() => {
  vi.unstubAllGlobals();
  reported.mockClear();
});

it('with a worker should bring back everything in order and end it', async () => {
  const worker = fakeWorker(handlers);
  const run = inBackground<TestJobs>({ start: () => worker, here: nowhere });
  const items = Array.from({ length: 1_001 }, (_, index) => index);
  const onProgress = vi.fn<(share: number) => void>();

  const given = await run('double', { content: 'ab', items }, { onProgress });

  expect(given).toEqual({ content: 'abab', items: items.map((item) => 2 * item) });
  expect(onProgress).toHaveBeenCalledExactlyOnceWith(0.5);
  expect(worker.isEnded).toBe(true);
});

it('with work that fails should fail with the same error and end the worker', async () => {
  const worker = fakeWorker(handlers);
  const run = inBackground<TestJobs>({ start: () => worker, here: nowhere });

  await expect(run('double', { content: '', items: [] })).rejects.toThrow(
    new RangeError('Nothing to do'),
  );
  expect(worker.isEnded).toBe(true);
});

it('with nobody waiting any more should end the worker in the middle of its work', async () => {
  const worker = fakeWorker(handlers);
  const run = inBackground<TestJobs>({ start: () => worker, here: nowhere });
  const stop = new AbortController();
  const waiting = run('wait', { content: null, items: [] }, { signal: stop.signal });
  await vi.waitFor(() => {
    expect(worker.onmessageerror).not.toBeNull();
  });

  stop.abort();

  await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  expect(worker.isEnded).toBe(true);
});

it('with nobody waiting any more should hand over nothing else', async () => {
  const worker = fakeWorker(handlers);
  const stop = new AbortController();
  const handOver = vi.spyOn(worker, 'postMessage').mockImplementation(() => {
    stop.abort();
  });
  const run = inBackground<TestJobs>({ start: () => worker, here: nowhere });
  const items = Array.from({ length: 10_000 }, (_, index) => index);

  const waiting = run('double', { content: 'a', items }, { signal: stop.signal });

  await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  expect(handOver).toHaveBeenCalledOnce();
  expect(worker.isEnded).toBe(true);
});

it('with nobody waiting any more before the worker has answered should end it at once', async () => {
  const worker = fakeWorker(handlers);
  const stop = new AbortController();
  const run = inBackground<TestJobs>({ start: () => worker, here: nowhere });
  const waiting = run('wait', { content: null, items: [] }, { signal: stop.signal });

  stop.abort();

  expect(worker.isEnded).toBe(true);
  await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
});

it('with a worker that breaks down should say so instead of waiting', async () => {
  const worker = fakeWorker(handlers);
  const run = inBackground<TestJobs>({ start: () => worker, here: nowhere });
  const waiting = run('wait', { content: null, items: [] });
  await vi.waitFor(() => {
    expect(worker.onmessageerror).not.toBeNull();
  });

  worker.onmessageerror?.(new MessageEvent('messageerror'));

  await expect(waiting).rejects.toThrow('cannot be read');
});

it.each<[string, boolean, Answer<TestJobs['double']>]>([
  ['gives more at once than agreed', true, { type: 'items', items: Array(251).fill(1) }],
  ['gives a list that nobody expects', false, { type: 'items', items: [1] }],
  ['does not say how far it is', true, { type: 'progress', share: Number.NaN }],
])('with a worker that %s should say so and end it', async (_, givesItems, answer) => {
  const worker = fakeWorker(handlers);
  const run = inBackground<TestJobs>({ start: () => worker, here: nowhere, givesItems });
  const onProgress = vi.fn<(share: number) => void>();
  const waiting = run('wait', { content: null, items: [] }, { onProgress });
  await vi.waitFor(() => {
    expect(worker.onmessageerror).not.toBeNull();
  });

  worker.onmessage?.(new MessageEvent('message', { data: answer }));

  await expect(waiting).rejects.toThrow('cannot be read');
  expect(worker.isEnded).toBe(true);
  expect(onProgress).not.toHaveBeenCalled();
});

it('with a browser that cannot do it in a worker should do the same on the page', async () => {
  const run = inBackground<TestJobs>({ start: null, here: async () => Promise.resolve(handlers) });

  expect(await run('double', { content: 'a', items: [4] })).toEqual({ content: 'aa', items: [8] });
  expect(reported).not.toHaveBeenCalled();
});

it('with a worker that is refused should do the work on the page and report it', async () => {
  const run = inBackground<TestJobs>({
    start: () => {
      throw new DOMException('Refused', 'SecurityError');
    },
    here: async () => Promise.resolve(handlers),
  });

  expect(await run('double', { content: 'a', items: [] })).toEqual({ content: 'aa', items: [] });
  expect(reported).toHaveBeenCalledOnce();
});

it('with a worker whose file does not arrive should do the work on the page', async () => {
  const worker = { ...fakeWorker(handlers), onmessage: null };
  const run = inBackground<TestJobs>({
    start: () => worker,
    here: async () => Promise.resolve(handlers),
  });
  const running = run('double', { content: 'a', items: [] });

  worker.onerror?.(Object.assign(new Event('error'), errorFields));

  expect(await running).toEqual({ content: 'aa', items: [] });
  expect(reported).toHaveBeenCalledOnce();
});

/** What the event of a browser says besides its type. */
const errorFields = { message: '', filename: '', lineno: 0, colno: 0, error: null };
