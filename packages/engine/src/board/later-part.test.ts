import { expect, it, vi } from 'vitest';
import { LaterPart } from './later-part.ts';

const part = { name: 'part' };

it('OBJ-04 AK18, Q-08: with something asked for before the part is there should do it afterwards', async () => {
  const later = new LaterPart(() => Promise.resolve(part));
  const act = vi.fn<(...given: unknown[]) => void>();

  later.use(act);
  const before = act.mock.calls.length;
  await vi.waitUntil(() => later.ready !== null);

  expect(before).toBe(0);
  expect(act).toHaveBeenCalledExactlyOnceWith(part);
});

it('OBJ-04 AK18: with the part there should act at once', () => {
  const later = new LaterPart(() => Promise.resolve(part), part);
  const act = vi.fn<(...given: unknown[]) => void>();

  later.use(act);

  expect(act).toHaveBeenCalledExactlyOnceWith(part);
});

it('Q-08: with the part asked for several times should load it once', () => {
  const load = vi.fn(() => Promise.resolve(part));
  const later = new LaterPart(load);

  later.prepare();
  later.prepare();
  later.use(() => undefined);

  expect(load).toHaveBeenCalledTimes(1);
});

it('ZUS-04: with loading failed once should try again when somebody needs it', async () => {
  const load = vi.fn(() => Promise.resolve(part));
  load.mockRejectedValueOnce(new Error('offline'));
  const later = new LaterPart(load);
  later.prepare();
  // The failure is known once everything that waits for it has run.
  const loading: { readonly value: unknown }[] = load.mock.results;
  await Promise.allSettled(loading.map(({ value }) => value));
  await Promise.resolve();
  const act = vi.fn<(...given: unknown[]) => void>();

  later.use(act);
  await vi.waitUntil(() => later.ready !== null);

  expect(act).toHaveBeenCalledExactlyOnceWith(part);
});
