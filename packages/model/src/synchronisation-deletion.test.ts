import { expect, it } from 'vitest';
import { alice, person } from './test-support/factories.ts';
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
import { eraseText } from './test-support/typing.ts';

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

  const field = late.client.get(note)?.texts['text'];
  const received = [field?.state ?? '', ...(field?.tail ?? [])].map((bytes) =>
    new TextDecoder().decode(Uint8Array.fromBase64(bytes)),
  );
  expect(received.join()).toContain('paragraph');
  expect(received.join()).not.toContain('SECRET');
});
