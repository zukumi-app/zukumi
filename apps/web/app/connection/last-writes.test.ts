import { beforeEach, expect, it, vi } from 'vitest';
import { lastWrites, LastWrites, removalIn, type LastWrite, type WriteKey } from './last-writes';

const [person, board] = ['mira', 'board'];
const keyOf = (id: string): WriteKey => [person, board, 'texts', id];
const kept = (id: string, text = 'Hello'): LastWrite => ({ key: keyOf(id), value: { text } });
const gone = (id: string): LastWrite => ({ key: keyOf(id), value: { removed: id } });

/** More characters than this do not fit into the storage. */
const room = 100;
let page: EventTarget & { visibilityState: string };
let last: LastWrites;

beforeEach(() => {
  const stored: Record<string, string> = {};
  const methods = {
    getItem: (name: string) => stored[name] ?? null,
    setItem: (name: string, value: string) => {
      if (value.length > room) throw new Error('No room');
      stored[name] = value;
    },
    removeItem: (name: string) => Reflect.deleteProperty(stored, name),
  };
  const storage = new Proxy(stored, {
    get: (_target, name) => methods[name as keyof typeof methods],
  });
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('document', page);
  last = new LastWrites();
  return () => {
    last.close();
    vi.unstubAllGlobals();
  };
});

function hide(): void {
  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));
}
const copies = () => lastWrites(person).map(({ key, value }) => [key[3], value]);

it('ZUS-05: with writes still open when the page goes away should copy them and name what is gone', () => {
  last.begin([kept('new'), gone('old')]);
  expect(copies()).toEqual([]);

  hide();

  expect(copies()).toEqual([
    ['new', { text: 'Hello' }],
    ['old', { removed: 'old' }],
  ]);
});

it('ZUS-05: with a text too large for a copy should not call gone what it was to replace', () => {
  last.begin([kept('small')]);
  last.begin([gone('old'), kept('new', 'x'.repeat(room))]);

  hide();

  expect(copies()).toEqual([['small', { text: 'Hello' }]]);
});

it('ZUS-05: with writes confirmed should leave neither copy nor mark', () => {
  const writes = [kept('new'), gone('old')];
  last.begin(writes);
  hide();

  last.end(writes);

  expect(copies()).toEqual([]);
});

it('ZUS-05: with something newer in the same place should keep its copy when the older one is confirmed', () => {
  const older = [kept('text', 'One')];
  hide();
  last.begin(older);
  last.begin([kept('text', 'Two')]);

  last.end(older);

  expect(copies()).toEqual([['text', { text: 'Two' }]]);
});

it('ZUS-05: with something discarded that could not be saved before should copy only the rest of that attempt', () => {
  last.begin([kept('discarded'), kept('other')]);
  const removal = [gone('discarded')];
  last.begin(removal);
  last.end(removal);

  hide();

  expect(copies()).toEqual([['other', { text: 'Hello' }]]);
});

it('ZUS-05: with the page in view again should copy nothing more', () => {
  hide();
  last.begin([kept('hidden')]);
  page.visibilityState = 'visible';
  last.begin([kept('shown')]);

  page.dispatchEvent(new Event('visibilitychange'));

  expect(copies()).toEqual([['hidden', { text: 'Hello' }]]);
});

const boardsOf = (writes: LastWrite[]) => writes.map(({ key }) => key.slice(0, 2).join('/'));

it.each([
  ['one board', [person, board], ['mira/board']],
  ['one person', [person], ['mira/board', 'mira/garden']],
  ['everybody', [], ['mira/board', 'mira/garden', 'jonas/board']],
])('ZUS-05: with the copies of %s wanted should find no others', (_case, wanted, found) => {
  hide();
  const places: [string, string][] = [
    [person, board],
    [person, 'garden'],
    ['jonas', board],
  ];
  last.begin(places.map(([of, on]) => ({ key: [of, on, 'texts', 'a'], value: {} })));

  const writes = lastWrites(...wanted);

  expect(boardsOf(writes)).toEqual(found);
});

it.each([
  ['a change', { removed: 'change' }, 'change'],
  ['a version', { removed: 3 }, 3],
  ['nothing that can be named', { removed: null }, undefined],
  ['a text that stays', { text: 'Hello' }, undefined],
  ['no value at all', null, undefined],
])('ZUS-05: with a mark for %s should tell what is gone', (_case, value, expected) => {
  expect(removalIn(value)).toBe(expected);
});
