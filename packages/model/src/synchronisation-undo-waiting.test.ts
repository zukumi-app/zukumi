import { expect, it } from 'vitest';
import type { Operation } from './operations.ts';
import { createKindOf, testId } from './test-support/factories.ts';
import { exchange, meeting, note, setX, xOf, type Meeting } from './test-support/meeting.ts';

/** Both change the note before they hear of each other. The server takes B first. */
function moveAtOnce({ board, a, b }: Meeting, ...own: number[]): void {
  for (const x of own) a.perform(setX(x));
  b.perform(setX(200));
  exchange(board, b, a);
}

it('ZFL-13 AK2: with a note moved at the same time should go back to where the other person put it', () => {
  const together = meeting();
  const { board, a, b } = together;
  moveAtOnce(together, 100);
  const moved = [xOf(a), xOf(b)];

  a.undo();
  exchange(board, a, b);

  expect(moved).toEqual([100, 100]);
  expect([xOf(a), xOf(b)]).toEqual([200, 200]);
});

it('ZFL-13 AK2: with two own moves over one at the same time should go back through both', () => {
  const together = meeting();
  const { board, a, b } = together;
  moveAtOnce(together, 100, 150);

  a.undo();
  exchange(board, a, b);
  const afterOne = xOf(b);
  a.undo();
  exchange(board, a, b);

  expect(afterOne).toBe(100);
  expect([xOf(a), xOf(b)]).toEqual([200, 200]);
});

it('ZFL-13 AK2: with a note moved at the same time should still know it after a reload and redo', () => {
  const together = meeting();
  const { board, a, b } = together;
  moveAtOnce(together, 100);
  a.reload();
  a.connect(0);
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);
  const back = xOf(b);
  a.redo();
  exchange(board, a, b);

  expect(back).toBe(200);
  expect([xOf(a), xOf(b)]).toEqual([100, 100]);
});

it('ZFL-13 AK2: with undo before the answer should go back to where the other person put it', () => {
  const { board, a, b } = meeting();
  b.perform(setX(200));
  a.perform(setX(100));
  a.undo();
  const shownAtOnce = xOf(a);

  exchange(board, b, a);

  expect(shownAtOnce).toBe(0);
  expect([xOf(a), xOf(b)]).toEqual([200, 200]);
});

it('ZFL-13 AK2: with undo and a reload before the answer should go back to the other value', () => {
  const { board, a, b } = meeting();
  b.perform(setX(200));
  a.perform(setX(100));
  b.connection?.deliverToServer();
  a.connection?.deliverToServer();
  a.undo();
  a.reload();
  a.connect(0);

  exchange(board, a, b);

  expect(xOf(b)).not.toBe(0);
  expect(xOf(a)).toBe(xOf(b));
});

it('ZFL-13 AK2: with a lost answer should not bring back a value from before the other person', () => {
  const { board, a, b } = meeting();
  b.perform(setX(200));
  a.perform(setX(100));
  b.connection?.deliverToServer();
  a.connection?.deliverToServer();
  a.loseConnection();
  a.connect(0);
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([100, 100]);
});

it('ZFL-13 AK2: with a lost answer and nobody else should still take the gestures back', () => {
  const { board, a, b } = meeting();
  a.perform([{ op: 'set', object: note, props: { color: 'mint' } }]);
  a.perform(setX(100));
  a.connection?.deliverToServer();
  a.loseConnection();
  a.connect(0);
  exchange(board, a, b);

  a.undo();
  a.undo();
  exchange(board, a, b);

  expect(b.client.get(note)?.props).toMatchObject({ x: 0, color: 'straw' });
});

it('ZFL-13 AK2: with undo twice before the answer should stop where the other person put it', () => {
  const { board, a, b } = meeting();
  a.perform(setX(100));
  exchange(board, a, b);
  b.perform(setX(200));
  a.perform(setX(300));
  a.undo();
  a.undo();

  exchange(board, b, a);

  expect([xOf(a), xOf(b)]).toEqual([200, 200]);
});

it('ZFL-13 AK2: with undo twice and redo before the answer should repeat the last gesture', () => {
  const { board, a, b } = meeting();
  a.perform(setX(100));
  exchange(board, a, b);
  b.perform(setX(200));
  a.perform(setX(300));
  a.undo();
  a.undo();
  a.redo();
  a.redo();

  exchange(board, b, a);

  expect([xOf(a), xOf(b)]).toEqual([300, 300]);
});

it('ZFL-13 AK2: with refused gestures and undo before the answer should save nothing of them', () => {
  const { board, a, b } = meeting();
  const refused = (x: number): Operation[] => [
    { op: 'set', object: note, props: { x } },
    { op: 'set', object: note, props: { width: -1 } },
  ];
  a.perform(refused(100));
  a.perform(refused(200));
  a.undo();

  exchange(board, a, b);

  expect(a.settled.filter(({ result }) => result.status === 'rejected')).not.toEqual([]);
  expect([xOf(a), xOf(b)]).toEqual([0, 0]);
});

it('ZFL-13 AK2: with a note taken out of its frame at the same time should leave it out', () => {
  const { board, a, b } = meeting();
  const frames = [testId(2), testId(3)] as const;
  const putInto = (parent: string | null): Operation[] => [
    { op: 'set', object: note, props: { parent } },
  ];
  a.perform(frames.map((id) => createKindOf(id, 'frame')));
  a.perform(putInto(frames[0]));
  exchange(board, a, b);
  b.perform(putInto(null));
  a.perform(putInto(frames[1]));
  a.undo();

  exchange(board, b, a);

  expect([a, b].map((tab) => tab.client.get(note)?.props)).toMatchObject([
    { parent: null },
    { parent: null },
  ]);
});

it('ZFL-13 AK2: with a reload between two answers should still take the last gesture back', () => {
  const { board, a, b } = meeting();
  a.perform(setX(100));
  a.perform(setX(200));
  a.connection?.deliverToServer();
  // The entry and the result of the first gesture.
  a.receive();
  a.receive();
  a.connection?.deliverToServer();
  a.reload();
  a.connect(0);
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([100, 100]);
});
