import { expect, it, vi } from 'vitest';
import { untilLoaded, type AskAgain } from './retry';

it('ZFL-15: with a part missing should ask and then load it again', async () => {
  const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('gone'));
  load.mockResolvedValue('part');
  const askAgain = vi.fn<AskAgain>(() => Promise.resolve());

  await expect(untilLoaded(load, askAgain)()).resolves.toBe('part');

  expect(askAgain).toHaveBeenCalledExactlyOnceWith(false);
});

it('ZFL-15: with a part missing twice should say so', async () => {
  const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('gone'));
  load.mockRejectedValueOnce(new Error('gone')).mockResolvedValue('part');
  const askAgain = vi.fn<AskAgain>(() => Promise.resolve());

  await untilLoaded(load, askAgain)();

  expect(askAgain.mock.calls).toEqual([[false], [true]]);
});
