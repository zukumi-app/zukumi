import { expect, it } from 'vitest';
import {
  board,
  clientWith,
  foreign,
  note,
  other,
  savedX,
  second,
  xOf,
} from '../test-support/board-client.ts';
import { entry, epoch, noteObject } from '../test-support/factories.ts';
import { createBoardClient } from './index.ts';

it('with an object left out while loading should ignore changes of it and apply the others', () => {
  const client = createBoardClient({ now: () => 0 });
  client.load({ ...board([noteObject(other)]), unreadable: [note] }, []);

  const { changed } = client.receive({
    type: 'entries',
    entries: [
      entry(11, foreign, savedX(5), { op: 'set', object: other, props: { x: 6 }, previous: 1 }),
      entry(12, second, { op: 'arrange', object: note, order: 'W00000' }),
    ],
  });

  expect(client.unreadable).toBe(1);
  expect(client.stand.seq).toBe(12);
  expect(client.get(note)).toBeUndefined();
  expect(client.get(other)?.props.x).toBe(6);
  expect([...changed]).toContain(other);
});

it('with a whole object after a damaged one should show it and count it no longer', () => {
  const client = createBoardClient({ now: () => 0 });
  client.load({ ...board([]), unreadable: [note] }, []);

  client.receive({
    type: 'entries',
    entries: [
      entry(11, foreign, { op: 'replace', object: noteObject(note, { x: 7 }), previous: 1 }),
      entry(12, second, savedX(8, 11)),
    ],
  });

  expect(client.unreadable).toBe(0);
  expect(xOf(client)).toBe(8);
});

it('with a damaged object deleted should count it no longer', () => {
  const client = createBoardClient({ now: () => 0 });
  client.load({ ...board([]), unreadable: [note] }, []);

  client.receive({
    type: 'entries',
    entries: [entry(11, foreign, { op: 'delete', object: note })],
  });

  expect(client.unreadable).toBe(0);
});

it('with an object that has become damaged meanwhile should no longer show the old version', () => {
  const client = clientWith(board([noteObject(note), noteObject(other)]));
  const stand = { epoch, seq: 12 };

  const { changed } = client.receive({
    type: 'catch_up',
    ...{ stand, objects: [], deleted: [], unreadable: [note] },
  });

  expect([...changed]).toEqual([note]);
  expect([...client.ids()]).toEqual([other]);
  expect(client.unreadable).toBe(1);
  expect(client.stand).toEqual(stand);
});

it('with the board loaded again without damage should count nothing any more', () => {
  const client = createBoardClient({ now: () => 0 });
  client.load({ ...board([]), unreadable: [note] }, []);

  client.load(board(), []);

  expect(client.unreadable).toBe(0);
});
