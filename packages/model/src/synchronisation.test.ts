import { expect, it } from 'vitest';
import type * as Y from 'yjs';
import { limits } from './limits.ts';
import { objectSize } from './objects.ts';
import { plainText } from './rich-text.ts';
import { alice, person, richText } from './test-support/factories.ts';
import {
  exchange,
  meeting,
  note,
  overruledOf,
  setX,
  textOf,
  type,
  xOf,
} from './test-support/meeting.ts';
import { eraseText, insertText, removeParagraph } from './test-support/typing.ts';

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
      return object === undefined ? undefined : objectSize(object);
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

  expect(a.client.get(note)?.texts['text']?.content).toEqual(richText('new'));
  expect(b.client.get(note)?.texts['text']?.content).toEqual(richText('new'));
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
