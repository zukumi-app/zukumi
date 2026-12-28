import { beforeEach, expect, it, vi } from 'vitest';
import { rememberPlace, type Place } from './keep-place';

class FakeTarget {
  readonly focus = vi.fn<(options?: FocusOptions) => void>();
}

interface FakeEntry {
  isConnected: boolean;
  target: FakeTarget | null;
  readonly querySelector: () => FakeTarget | null;
}

function fakeEntry(): FakeEntry {
  const entry: FakeEntry = {
    isConnected: true,
    target: new FakeTarget(),
    querySelector: () => entry.target,
  };
  return entry;
}

let entries: FakeEntry[];

beforeEach(() => {
  vi.stubGlobal('HTMLElement', FakeTarget);
  entries = [fakeEntry(), fakeEntry(), fakeEntry()];
  return () => {
    vi.unstubAllGlobals();
  };
});

/** Something in the entry at this place of the page. */
const inEntry = (index: number): Place => {
  const page = { ...fakeEntry(), querySelectorAll: () => entries };
  const own = Object.assign(entries[index] ?? fakeEntry(), { querySelectorAll: () => [] });
  return { closest: (selector) => (selector === 'main' ? page : own) };
};

const focused = (): number[] =>
  entries.flatMap(({ target }, index) =>
    (target?.focus.mock.calls.length ?? 0) > 0 ? [index] : [],
  );

function remove(index: number): void {
  const entry = entries[index];
  if (entry !== undefined) entry.isConnected = false;
}

it.each([
  ['the first', 0, 1],
  ['one in the middle', 1, 2],
  ['the last', 2, 1],
])('with %s of the entries gone should go on beside it', (_case, gone, next) => {
  const goOn = rememberPlace(inEntry(gone));
  remove(gone);

  const hasFound = goOn();

  expect(hasFound).toBe(true);
  expect(focused()).toEqual([next]);
});

it('with a new focus should leave the page where it is', () => {
  const goOn = rememberPlace(inEntry(0));
  remove(0);

  goOn();

  expect(entries[1]?.target?.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
});

it('with an entry that offers nothing any more should pass over it', () => {
  const goOn = rememberPlace(inEntry(0));
  if (entries[0] !== undefined) entries[0].target = null;

  goOn();

  expect(focused()).toEqual([1]);
});

it.each([
  ['with no entry left', () => rememberPlace(inEntry(0))],
  ['with nothing to start from', () => rememberPlace(null)],
])('%s should say so', (_case, remember) => {
  const goOn = remember();
  for (const index of entries.keys()) remove(index);

  expect(goOn()).toBe(false);
});
