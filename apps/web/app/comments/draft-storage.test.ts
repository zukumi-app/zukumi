import { beforeEach, expect, it, vi } from 'vitest';
import { draftsInTab } from './draft-storage';

const idOf = (number: number): string => `00000000-0000-4000-8000-00000000000${String(number)}`;
const [mira, jonas, board, other] = [idOf(1), idOf(2), idOf(3), idOf(4)];
const reply = { text: 'Ask @Jonas', mentions: [{ start: 4, end: 10, person: jonas }] };
let entries: Map<string, string>;

beforeEach(() => {
  entries = new Map();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  });
  return () => {
    vi.unstubAllGlobals();
  };
});

it('ZUS-07 AK1: with the page loaded again should still have the text and its mentions', () => {
  draftsInTab(mira, board).write(new Map([['thread', reply]]));

  expect([...draftsInTab(mira, board).read()]).toEqual([['thread', reply]]);
});

it('ZUS-07 AK1: with another person or another board should show nothing of it', () => {
  draftsInTab(mira, board).write(new Map([['thread', reply]]));

  expect(draftsInTab(jonas, board).read().size).toBe(0);
  expect(draftsInTab(mira, other).read().size).toBe(0);
});

it('ZUS-07 AK1: with the last text sent or discarded should leave nothing behind', () => {
  const storage = draftsInTab(mira, board);
  storage.write(new Map([['thread', reply]]));

  storage.write(new Map());

  expect(entries.size).toBe(0);
});

it.each(['no json', '{"thread":"text"}'])('with %s kept should begin with empty fields', (kept) => {
  entries.set(`zukumi-comments/${mira}/${board}`, kept);

  expect(draftsInTab(mira, board).read().size).toBe(0);
});

it('with a full storage should not disturb the person writing', () => {
  vi.stubGlobal('sessionStorage', {
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  });

  expect(() => {
    draftsInTab(mira, board).write(new Map([['thread', reply]]));
  }).not.toThrow();
});
