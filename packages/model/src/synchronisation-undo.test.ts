import { expect, it } from 'vitest';
import {
  exchange,
  meeting,
  note,
  overruledOf,
  setX,
  textOf,
  type,
  xOf,
  type Meeting,
} from './test-support/meeting.ts';
import type { Tab } from './test-support/tab.ts';

it('with a reloaded page should still undo the last gesture', () => {
  const { board, a, b } = meeting();
  a.perform(setX(7));
  exchange(board, a, b);
  a.reload();
  a.connect(0);
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([0, 0]);
});

it('ZFL-13 AK2: with two changes of one property should take back both one after the other', () => {
  const { board, a, b } = meeting();
  a.perform(setX(1));
  a.perform(setX(2));
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);
  a.undo();
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([0, 0]);
});

it('ZFL-13 AK2: with a value changed by someone else should skip to the step before', () => {
  const { board, a, b } = meeting();
  a.perform([{ op: 'set', object: note, props: { color: 'mint' } }]);
  a.perform(setX(7));
  exchange(board, a, b);
  b.perform(setX(5));
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);

  expect(b.client.get(note)?.props).toMatchObject({ x: 5, color: 'straw' });
});

it('ZFL-13 AK2: with undo before any answer should still take the gesture back', () => {
  const { board, a, b } = meeting();
  a.perform(setX(7));
  a.undo();

  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([0, 0]);
  expect(overruledOf(a)).toEqual([]);
});

it('with undo before any answer should show the old value at once', () => {
  const { a } = meeting();
  a.perform(setX(7));

  a.undo();

  expect(xOf(a)).toBe(0);
});

it('ZFL-13 AK2: with undo of an overruled change should keep the value of the other person', () => {
  const { board, a, b } = meeting();
  a.loseConnection();
  a.perform(setX(7));
  b.perform(setX(5));
  exchange(board, b);
  a.connect(0);
  a.undo();

  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([5, 5]);
});

it('with a deletion taken back should show the object at once and then to everyone', () => {
  const { board, a, b } = meeting();
  a.perform([{ op: 'delete', object: note }]);
  exchange(board, a, b);

  a.undo();
  const shownAtOnce = a.client.get(note);
  exchange(board, a, b);

  expect(shownAtOnce).toBeDefined();
  expect(b.client.get(note)).toBeDefined();
});

it('ZFL-13 AK2: with a deletion taken back should still leave the earlier value of someone else', () => {
  const { board, a, b } = meeting();
  a.perform(setX(1));
  exchange(board, a, b);
  b.perform(setX(5));
  exchange(board, a, b);
  a.perform([{ op: 'delete', object: note }]);
  exchange(board, a, b);
  a.undo();
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([5, 5]);
});

it('ZFL-13 AK2: with foreign text under later own text should keep the own note and say so', () => {
  const { board, a, b } = meeting();
  for (const [tab, text] of [
    [a, 'one'],
    [b, 'two'],
    [a, 'three'],
  ] as const) {
    type(tab, text);
    exchange(board, a, b);
  }

  const action = a.history.undo(a.client);

  expect(action).toMatchObject({ operations: [], keptObjects: [note] });
});

it('ZFL-13 AK2: with foreign text under later own text should still know it after a reload', () => {
  const { board, a, b } = meeting();
  type(b, 'two');
  exchange(board, a, b);
  type(a, 'three');
  exchange(board, a, b);
  a.reload();

  expect(a.history.undo(a.client)).toMatchObject({ keptObjects: [note] });
});

it('ZFL-13 AK2: with a foreign move under a later own one should keep the own note', () => {
  const { board, a, b } = meeting();
  b.perform(setX(5));
  exchange(board, a, b);
  a.perform(setX(7));
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);
  a.undo();
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([5, 5]);
});

it('ZFL-13 AK2: with a foreign value between two own ones should stop at the foreign one', () => {
  const { board, a, b } = meeting();
  for (const [tab, x] of [
    [a, 1],
    [b, 5],
    [a, 3],
  ] as const) {
    tab.perform(setX(x));
    exchange(board, a, b);
  }
  a.undo();
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([5, 5]);
});

it('ZFL-13 AK2: with a foreign value between two own ones should stop there after a reload', () => {
  const { board, a, b } = meeting();
  for (const [tab, x] of [
    [a, 1],
    [b, 5],
    [a, 3],
  ] as const) {
    tab.perform(setX(x));
    exchange(board, a, b);
  }
  a.reload();
  a.connect(0);
  exchange(board, a, b);
  a.undo();
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([5, 5]);
});

it('ZFL-13 AK2: with an overruled value before the later own one should stop at the foreign one', () => {
  const { board, a, b } = meeting();
  a.loseConnection();
  a.perform(setX(1));
  b.perform(setX(5));
  exchange(board, b);
  a.connect(0);
  exchange(board, a, b);
  a.perform(setX(3));
  exchange(board, a, b);
  a.undo();
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([5, 5]);
});

function colour(tab: Tab, color: string): void {
  tab.perform([{ op: 'set', object: note, props: { color } }]);
}

function colourOf(tab: Tab): unknown {
  const object = tab.client.get(note);
  return object?.kind === 'note' ? object.props.color : undefined;
}

/** A has coloured the own note after B did, and has taken that back. */
function recoloured(): Meeting {
  const all = meeting();
  const { board, a, b } = all;
  colour(b, 'mint');
  exchange(board, a, b);
  colour(a, 'sky');
  exchange(board, a, b);
  a.undo();
  exchange(board, a, b);
  return all;
}

it('ZFL-13 AK2: with a foreign colour under an own one should keep the own note and say so', () => {
  const { a } = recoloured();

  expect(a.history.undo(a.client)).toMatchObject({ operations: [], keptObjects: [note] });
});

it('ZFL-13 AK2: with a foreign colour under an own one should show it again to everyone', () => {
  const { board, a, b } = recoloured();

  a.undo();
  exchange(board, a, b);

  expect([colourOf(a), colourOf(b)]).toEqual(['mint', 'mint']);
});

it('ZFL-13 AK2: with a foreign colour under an own one should still know it after a reload', () => {
  const { board, a, b } = recoloured();
  a.reload();
  a.connect(0);
  exchange(board, a, b);

  expect(a.history.undo(a.client)).toMatchObject({ operations: [], keptObjects: [note] });
});

it('ZFL-13 AK2: with a foreign colour only known from catching up should keep the own note', () => {
  const { board, a, b } = meeting();
  a.loseConnection();
  colour(b, 'mint');
  exchange(board, b);
  a.connect(1);
  exchange(board, a, b);
  colour(a, 'sky');
  exchange(board, a, b);
  a.undo();
  exchange(board, a, b);

  expect(a.history.undo(a.client)).toMatchObject({ operations: [], keptObjects: [note] });
});

it('ZFL-13 AK2: with an own colour saved right before the connection broke should keep the note', () => {
  const { board, a, b } = meeting();
  colour(b, 'mint');
  b.connection?.deliverToServer();
  colour(a, 'sky');
  a.connection?.deliverToServer();
  a.reload();
  a.connect(1);
  exchange(board, a, b);
  a.undo();
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);

  expect([a.client.get(note), b.client.get(note)]).not.toContain(undefined);
});

it('ZFL-13 AK2: with foreign text the person has not seen yet should keep the own note', () => {
  const { board, a, b } = meeting();
  type(b, 'two');
  b.connection?.deliverToServer();
  type(a, 'one');
  a.undo();

  exchange(board, a, b);

  expect(textOf(a)).toHaveLength('onetwo'.length);
  expect(textOf(b)).toBe(textOf(a));
});

it('ZFL-13 AK2: with a lost answer should learn of the foreign text from the repeated one', () => {
  const { board, a, b } = meeting();
  type(b, 'two');
  b.connection?.deliverToServer();
  type(a, 'one');
  a.connection?.deliverToServer();
  a.connect(1);
  exchange(board, a, b);

  expect(a.history.undo(a.client)).toMatchObject({ keptObjects: [note] });
});
