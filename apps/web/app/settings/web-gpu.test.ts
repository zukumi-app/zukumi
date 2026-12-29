import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { signedIn, somebody } from '../session/test-support';
import { chooseWebGpu, hasWebGpuFailed, prefersWebGpu, usesWebGpu } from './web-gpu';

vi.mock('../session/session', async () => ({
  currentMe: (await import('../session/test-support')).signedIn,
}));

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
  signedIn.value = somebody('mira');
});

afterEach(() => {
  signedIn.value = null;
  hasWebGpuFailed.value = false;
  vi.unstubAllGlobals();
});

it('PER-10 AK1: with nothing chosen should be off', () => {
  expect(prefersWebGpu.value).toBe(false);
});

it('PER-10 AK6: with it chosen should be on at once, on this device and for this person only', () => {
  const answers = [prefersWebGpu.value];

  chooseWebGpu(true);
  answers.push(prefersWebGpu.value);
  signedIn.value = somebody('aylin');
  answers.push(prefersWebGpu.value);

  expect(answers).toEqual([false, true, false]);
});

it('PER-10 AK4: with it failed should stay chosen but not be tried on the next board', () => {
  chooseWebGpu(true);

  hasWebGpuFailed.value = true;

  expect([usesWebGpu.value, prefersWebGpu.value]).toEqual([true, false]);
});

it('PER-10 AK1: with it switched off again should be off', () => {
  chooseWebGpu(true);

  chooseWebGpu(false);

  expect(prefersWebGpu.value).toBe(false);
});
