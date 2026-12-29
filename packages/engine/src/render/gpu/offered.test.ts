import { afterEach, expect, it, vi } from 'vitest';
import { offersWebGpu } from './offered.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

const card = { info: { isFallbackAdapter: false } };
const processor = { info: { isFallbackAdapter: true } };

it.each([
  ['a graphics card', () => Promise.resolve(card), true],
  ['only the processor', () => Promise.resolve(processor), false],
  ['nothing to draw with', () => Promise.resolve(null), false],
  ['a browser that refuses', () => Promise.reject(new Error('blocked')), false],
])(
  'PER-10 AK2: with %s should tell whether WebGPU is of use',
  async (_, requestAdapter, isOffered) => {
    vi.stubGlobal('navigator', { gpu: { requestAdapter } });

    expect(await offersWebGpu()).toBe(isOffered);
  },
);

it('PER-10 AK2: with a browser without WebGPU should not offer it', async () => {
  vi.stubGlobal('navigator', {});

  expect(await offersWebGpu()).toBe(false);
});
