import { expect, it, vi } from 'vitest';
import { bringIntoSight } from './bring-into-sight';

it.each([
  ['the keyboard', true, 1],
  ['the pointer', false, 0],
])(
  'BAR-06 AK3: with a control focused by %s should scroll it into sight: %s',
  (_by, isByKeyboard, times) => {
    const scrollIntoView = vi.fn<() => void>();

    bringIntoSight({ matches: () => isByKeyboard, scrollIntoView });

    expect(scrollIntoView).toHaveBeenCalledTimes(times);
  },
);
