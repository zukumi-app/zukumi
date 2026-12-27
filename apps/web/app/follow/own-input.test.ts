import { beforeEach, expect, it, vi } from 'vitest';
import { OwnInput } from './own-input';

const idle = { isWriting: false, isDragging: false };
let input: OwnInput;

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  input = new OwnInput();
  return () => {
    vi.useRealTimers();
  };
});

it('ZUS-03 AK2: with nothing done yet should not take the person for busy', () => {
  expect(input.isActing(idle)).toBe(false);
});

it('ZUS-03 AK2: with something being dragged should count as busy', () => {
  expect(input.isActing({ ...idle, isDragging: true })).toBe(true);
});

it.each([
  ['just before three seconds have passed', 2_999, true],
  ['after three seconds', 3_000, false],
])(
  'ZUS-03 AK2: with a field open and the last character %s should say so',
  (_case, passed, expected) => {
    input.typed();

    vi.advanceTimersByTime(passed);

    expect(input.isActing({ ...idle, isWriting: true })).toBe(expected);
  },
);

it('ZUS-03 AK2: with a field open and nothing typed should not count as busy', () => {
  expect(input.isActing({ ...idle, isWriting: true })).toBe(false);
});

it('ZUS-03 AK2: with the field left should no longer count as busy', () => {
  input.typed();

  expect(input.isActing(idle)).toBe(false);
});

it.each([
  ['just before a second has passed', 999, true],
  ['after a second', 1_000, false],
])(
  'ZFL-01 AK4, ZUS-03 AK2: with the last turn of the wheel %s should say so',
  (_case, passed, expected) => {
    input.scrolled();
    vi.advanceTimersByTime(400);
    input.scrolled();

    vi.advanceTimersByTime(passed);

    expect(input.isActing(idle)).toBe(expected);
  },
);
