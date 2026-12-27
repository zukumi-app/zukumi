import { expect, it } from 'vitest';
import type * as Y from 'yjs';
import { limits } from './limits.ts';
import { objectSize } from './objects.ts';
import { type Operation } from './operations.ts';
import { plainText } from './rich-text.ts';
import { createSimulation, type BoardSimulation, type SimulatedPerson } from './testing.ts';
import {
  alice,
  bob,
  createNote,
  idSource,
  person,
  richText,
  testId,
} from './test-support/factories.ts';
import { Tab } from './test-support/tab.ts';
import { eraseText, insertText, removeParagraph } from './test-support/typing.ts';

const note = testId(1);

interface Meeting {
  board: BoardSimulation;
  a: Tab;
  b: Tab;
  open: (who: SimulatedPerson, instance: number) => Tab;
}

/** Two people on different instances with one note in front of them. */
function meeting(): Meeting {
  const newId = idSource();
  const now = (): number => 0;
  const board = createSimulation({ now, newId });
  const open = (who: SimulatedPerson, instance: number): Tab => {
    const tab = new Tab({ board, person: who, now, newId });
    tab.connect(instance);
    return tab;
  };
  const a = open(person({ account: alice }), 0);
  const b = open(person({ account: bob }), 1);
  a.perform([createNote(note)]);
  exchange(board, a, b);
  return { board, a, b, open };
}

function exchange(board: BoardSimulation, ...tabs: Tab[]): void {
  for (let isMoving = true; isMoving;) {
    const isSending = tabs.map((tab) => tab.connection?.deliverToServer() ?? false);
    for (const instance of [0, 1]) board.synchronise(instance);
    const isReceiving = tabs.map((tab) => tab.receive());
    isMoving = [...isSending, ...isReceiving].includes(true);
  }
}

function setX(x: number): Operation[] {
  return [{ op: 'set', object: note, props: { x } }];
}

function xOf(tab: Tab): number | undefined {
  return tab.client.get(note)?.props.x;
}

function textOf(tab: Tab): string {
  const text = tab.client.get(note)?.texts.text;
  return text === undefined ? '' : plainText(text.content);
}

function overruledOf({ settled }: Tab): unknown[] {
  return settled.flatMap(({ result }) => (result.status === 'accepted' ? result.overruled : []));
}

it.each(['normal', 'wide'])(
  'NOT-03 AK3: with two people scaling a %s note at once should keep its format for both',
  (format) => {
    const { board, a, b } = meeting();
    a.perform([{ op: 'set', object: note, props: { format } }]);
    exchange(board, a, b);
    a.perform([{ op: 'set', object: note, props: { scale: 2 } }]);
    b.perform([{ op: 'set', object: note, props: { scale: 0.5, x: 40 } }]);

    exchange(board, a, b);

    const [ofA, ofB] = [a, b].map((tab) => {
      const object = tab.client.get(note);
      return object && objectSize(object);
    });
    expect(ofA).toEqual(ofB);
    expect((ofA?.width ?? 0) / Number(ofA?.height)).toBeCloseTo(format === 'wide' ? 1.7 : 1);
  },
);

it('ZUS-04 AK3: with two offline writes of one property should end with the second', () => {
  const { board, a, b } = meeting();
  a.loseConnection();
  a.perform(setX(1));
  a.perform(setX(2));

  a.connect(1);
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([2, 2]);
  expect(overruledOf(a)).toEqual([]);
});

it('ZUS-04 AK3: with a lost answer after saving should apply both offline writes once', () => {
  const { board, a, b } = meeting();
  a.loseConnection();
  a.perform(setX(1));
  a.connect(0);
  a.connection?.deliverToServer();
  while (a.receive());
  a.connection?.deliverToServer();
  a.loseConnection();
  a.perform(setX(2));

  a.connect(1);
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([2, 2]);
  expect(overruledOf(a)).toEqual([]);
  expect(board.entries).toHaveLength(3);
});

it('ZUS-04 AK4: with a newer value of someone else should overrule both offline writes', () => {
  const { board, a, b } = meeting();
  a.loseConnection();
  a.perform(setX(1));
  a.perform(setX(2));
  b.perform(setX(5));
  exchange(board, b);

  a.connect(0);
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([5, 5]);
  expect(overruledOf(a)).toHaveLength(2);
});

it('ZUS-04 AK4: with a lost answer and a newer value should keep the newer value', () => {
  const { board, a, b } = meeting();
  a.perform(setX(1));
  a.connection?.deliverToServer();
  a.loseConnection();
  a.perform(setX(2));
  board.synchronise(1);
  exchange(board, b);
  b.perform(setX(5));
  exchange(board, b);

  a.connect(0);
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([5, 5]);
});

it('with a page reloaded between two answers should not lose the second write', () => {
  const { board, a, b } = meeting();
  a.perform(setX(1));
  a.connection?.deliverToServer();
  a.perform(setX(2));
  while (a.receive());
  a.reload();

  a.connect(0);
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([2, 2]);
  expect(overruledOf(a)).toEqual([]);
});

it('with an object deleted while someone writes should keep the text', () => {
  const { board, a, b } = meeting();
  a.edit(note, (fragment) => {
    insertText(fragment, 'almost');
  });
  b.perform([{ op: 'delete', object: note }]);
  b.connection?.deliverToServer();

  exchange(board, a, b);

  expect(a.client.get(note)).toBeUndefined();
  expect(a.keptTexts).toEqual([
    { object: note, field: 'text', content: richText('almost'), cause: 'deleted', at: 0 },
  ]);
});

it('with a refused text and more to follow should keep the newest text once', () => {
  const { board, a, b } = meeting();
  a.loseConnection();
  for (const [offset, character] of ['a', 'b', 'c'].entries()) {
    a.edit(note, (fragment) => {
      insertText(fragment, character, { offset });
    });
  }
  board.changeRight(alice, 'view');

  a.connect(0);
  exchange(board, a, b);

  expect(a.keptTexts.map(({ content, cause }) => [plainText(content), cause])).toEqual([
    ['abc', 'forbidden'],
  ]);
  expect(textOf(a)).toBe('');
  expect(a.client.pending).toEqual([]);
});

it('OBJ-01 AK4: with an editor opened again should build on the own waiting text', () => {
  const { board, a, b } = meeting();
  a.loseConnection();
  a.edit(note, (fragment) => {
    insertText(fragment, 'one');
  });
  a.closeEditor(note);
  a.edit(note, (fragment) => {
    insertText(fragment, ' two', { offset: 3 });
  });

  a.connect(1);
  exchange(board, a, b);

  expect([textOf(a), textOf(b)]).toEqual(['one two', 'one two']);
});

it('with text typed without connection should show it at once', () => {
  const { a } = meeting();
  a.loseConnection();

  a.edit(note, (fragment) => {
    insertText(fragment, 'offline');
  });

  expect(textOf(a)).toBe('offline');
});

it('ZUS-04 AK3: with more offline writing than fits into a message should save everything', () => {
  const { board, a, b } = meeting();
  const draft = 'x'.repeat(8_000);
  a.loseConnection();
  for (let round = 0; round < 110; round += 1) {
    type(a, draft);
    a.edit(note, (fragment) => {
      eraseText(fragment, { length: draft.length });
    });
  }
  type(a, 'done');
  const waiting = a.client.pending.map(({ transaction }) => transaction);

  a.connect(1);
  exchange(board, a, b);

  expect(JSON.stringify(waiting).length).toBeGreaterThan(limits.messageBytes);
  expect(a.client.pending).toEqual([]);
  expect(textOf(b)).toBe('done');
});

it('OBJ-01 AK4: with two people typing at once should show both the same text', () => {
  const { board, a, b } = meeting();
  a.edit(note, (fragment) => {
    insertText(fragment, 'left');
  });
  b.edit(note, (fragment) => {
    insertText(fragment, 'right');
  });

  exchange(board, a, b);

  expect(textOf(a)).toBe(textOf(b));
  expect(textOf(a)).toHaveLength('leftright'.length);
});

it('with the last paragraphs deleted by different people should leave both one paragraph', () => {
  const { board, a, b } = meeting();
  a.edit(note, (fragment) => {
    insertText(fragment, 'one');
  });
  exchange(board, a, b);
  const removeFirst = (fragment: Y.XmlFragment): void => {
    removeParagraph(fragment);
  };
  a.edit(note, removeFirst);
  b.edit(note, removeFirst);

  exchange(board, a, b);
  a.edit(note, (fragment) => {
    insertText(fragment, 'new');
  });
  exchange(board, a, b);

  expect(a.client.get(note)?.texts.text?.content).toEqual(richText('new'));
  expect(b.client.get(note)?.texts.text?.content).toEqual(richText('new'));
});

it('with a failed instance should continue on another one without loss', () => {
  const { board, a, b } = meeting();
  a.perform(setX(1));
  a.connection?.deliverToServer();
  board.restart(0);
  a.loseConnection();
  a.perform([{ op: 'set', object: note, props: { y: 3 } }]);

  a.connect(1);
  exchange(board, a, b);

  expect(b.client.get(note)?.props).toMatchObject({ x: 1, y: 3 });
});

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

function type(tab: Tab, text: string): void {
  tab.edit(note, (fragment) => {
    insertText(fragment, text);
  });
}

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

it('ZFL-13 AK2: with only own text and moves should delete the own note', () => {
  const { board, a, b } = meeting();
  type(a, 'one');
  a.perform(setX(7));
  type(a, 'two');
  exchange(board, a, b);
  a.undo();

  a.undo();
  exchange(board, a, b);

  expect(b.client.get(note)).toBeUndefined();
});

it('ZFL-13 AK2: with only own changes should delete the own note after a reload as well', () => {
  const { board, a, b } = meeting();
  type(a, 'one');
  type(a, 'two');
  exchange(board, a, b);
  a.reload();
  a.connect(0);
  exchange(board, a, b);

  a.undo();
  exchange(board, a, b);

  expect(b.client.get(note)).toBeUndefined();
});

it('ZUS-04 AK4: with foreign text under own offline text should not delete the object', () => {
  const { board, a, b } = meeting();
  a.loseConnection();
  type(a, 'one');
  a.perform([{ op: 'delete', object: note }]);
  type(b, 'two');
  exchange(board, b);

  a.connect(0);
  exchange(board, a, b);

  expect(textOf(b)).toHaveLength('onetwo'.length);
});

it('ZUS-04 AK3: with only own offline text should delete the object', () => {
  const { board, a, b } = meeting();
  type(b, 'two');
  exchange(board, a, b);
  a.loseConnection();
  type(a, 'one');
  a.perform([{ op: 'delete', object: note }]);

  a.connect(0);
  exchange(board, a, b);

  expect(b.client.get(note)).toBeUndefined();
});

it('ZFL-13 AK2: with the object of someone else deleted and restored should delete it again', () => {
  const { board, a, b } = meeting();
  b.perform([{ op: 'delete', object: note }]);
  exchange(board, a, b);
  b.undo();
  exchange(board, a, b);

  b.redo();
  exchange(board, a, b);

  expect(a.client.get(note)).toBeUndefined();
});

it('ZFL-13 AK2: with a change of someone else since the restoration should keep the object', () => {
  const { board, a, b } = meeting();
  b.perform([{ op: 'delete', object: note }]);
  exchange(board, a, b);
  b.undo();
  exchange(board, a, b);
  a.perform(setX(5));
  exchange(board, a, b);

  b.redo();
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([5, 5]);
});

it('ZFL-13 AK2: with an object someone else has just deleted should not bring it back', () => {
  const { board, a, b } = meeting();
  b.perform([{ op: 'delete', object: note }]);
  b.connection?.deliverToServer();
  a.perform([{ op: 'delete', object: note }]);
  a.undo();

  exchange(board, a, b);

  expect([a.client.get(note), b.client.get(note)]).toEqual([undefined, undefined]);
  expect(a.client.pending).toEqual([]);
});

it('ZFL-13 AK2: with an object deleted by someone else meanwhile should not bring it back later', () => {
  const { board, a, b } = meeting();
  a.loseConnection();
  a.perform([{ op: 'delete', object: note }]);
  a.undo();
  b.perform([{ op: 'delete', object: note }]);
  exchange(board, b);

  a.connect(0);
  exchange(board, a, b);

  expect([a.client.get(note), b.client.get(note)]).toEqual([undefined, undefined]);
});

it('ZFL-13 AK2: with a change and a deletion in one gesture should repeat both at once', () => {
  const { board, a, b } = meeting();
  a.perform([...setX(7), { op: 'delete', object: note }]);
  a.undo();
  a.redo();

  exchange(board, a, b);

  expect([a.client.get(note), b.client.get(note)]).toEqual([undefined, undefined]);
  expect(overruledOf(a)).toEqual([]);
});

it('ZUS-04 AK3: with a lost answer to change and deletion should delete the restored object', () => {
  const { board, a, b } = meeting();
  a.perform(setX(7));
  a.perform([{ op: 'delete', object: note }]);
  a.connection?.deliverToServer();
  a.connection?.deliverToServer();
  a.loseConnection();
  a.undo();
  a.perform([{ op: 'delete', object: note }]);

  a.connect(0);
  exchange(board, a, b);

  expect([a.client.get(note), b.client.get(note)]).toEqual([undefined, undefined]);
  expect(overruledOf(a)).toEqual([]);
});

it('ZFL-13 AK2: with everything still on its way should repeat a deletion of someone else’s object', () => {
  const { board, a, b } = meeting();
  b.perform([{ op: 'delete', object: note }]);
  b.undo();
  b.redo();

  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([undefined, undefined]);
  expect(overruledOf(b)).toEqual([]);
});

it('ZUS-04 AK4: with an object only deleted and restored meanwhile should apply offline writes', () => {
  const { board, a, b } = meeting();
  b.loseConnection();
  b.perform(setX(5));
  a.perform([{ op: 'delete', object: note }]);
  a.undo();
  exchange(board, a);

  b.connect(1);
  exchange(board, a, b);

  expect([xOf(a), xOf(b)]).toEqual([5, 5]);
});

it('with a restoration missed after the deletion should catch up with the object', () => {
  const { board, a, b } = meeting();
  a.perform([{ op: 'delete', object: note }]);
  exchange(board, a, b);
  b.loseConnection();
  a.undo();
  exchange(board, a);

  b.connect(1);
  exchange(board, a, b);

  expect(b.client.get(note)).toEqual(a.client.get(note));
});

it('ZFL-13 AK2: with a deletion taken back and repeated should delete the object again', () => {
  const { board, a, b } = meeting();
  a.perform([{ op: 'delete', object: note }]);
  exchange(board, a, b);
  a.undo();
  exchange(board, a, b);

  a.redo();
  exchange(board, a, b);

  expect(b.client.get(note)).toBeUndefined();
});

it('B17: with a note restored on another instance should not pass on deleted characters', () => {
  const { board, a, b, open } = meeting();
  type(b, 'SECRET');
  exchange(board, a, b);
  b.edit(note, (fragment) => {
    eraseText(fragment, { length: 6 });
  });
  exchange(board, a, b);
  const late = open(person({ account: alice }), 1);
  a.perform([{ op: 'delete', object: note }]);
  exchange(board, a, b, late);

  a.undo();
  exchange(board, a, b, late);

  const field = late.client.get(note)?.texts.text;
  const received = [field?.state ?? '', ...(field?.tail ?? [])].map((bytes) =>
    new TextDecoder().decode(Uint8Array.fromBase64(bytes)),
  );
  expect(received.join()).toContain('paragraph');
  expect(received.join()).not.toContain('SECRET');
});

it('with a third tab opened later should show the same board', () => {
  const { board, a, b, open } = meeting();
  a.edit(note, (fragment) => {
    insertText(fragment, 'text');
  });
  exchange(board, a, b);

  const late = open(person({ account: alice }), 1);
  exchange(board, a, b, late);

  expect(late.client.get(note)?.props).toEqual(a.client.get(note)?.props);
  expect(textOf(late)).toBe('text');
});
