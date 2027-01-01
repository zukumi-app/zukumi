import { expect, it } from 'vitest';
import type { Operation } from './operations.ts';
import { createNote, testId } from './test-support/factories.ts';
import { together } from './test-support/together.ts';

const note = testId(1);
const remove: Operation = { op: 'delete', object: note };
const restore: Operation = { op: 'restore', object: note };

it('ZFL-13 AK2: with an object somebody brought back and deleted again should leave it deleted', () => {
  const { mine, theirs, after, seen } = together(createNote(note));
  after(() => {
    mine.perform([remove]);
  });
  after(() => {
    theirs.perform([restore]);
  });
  after(() => {
    theirs.perform([remove]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(note)).toBeUndefined();
  expect(mine.client.get(note)).toBeUndefined();
});

it('ZFL-13 AK2: with an object somebody deletes again at the same moment should leave it deleted', () => {
  const { mine, theirs, after, seen } = together(createNote(note));
  after(() => {
    mine.perform([remove]);
  });

  after(() => {
    theirs.perform([restore]);
    theirs.connection?.deliverToServer();
    theirs.perform([remove]);
    theirs.connection?.deliverToServer();
    mine.undo();
  });

  expect(seen(note)).toBeUndefined();
});

it('ZFL-13 AK1: with an own deletion repeated should bring the object back each time', () => {
  const { mine, after, seen } = together(createNote(note, { x: 7 }));
  after(() => {
    mine.perform([remove]);
  });
  after(() => {
    mine.undo();
  });
  after(() => {
    mine.redo();
  });

  after(() => {
    mine.undo();
  });

  expect(seen(note)?.props).toMatchObject({ x: 7 });
});

it('ZFL-13 AK1: with an own deletion after a reload should bring the object back', () => {
  const { mine, after, seen } = together(createNote(note, { x: 7 }));
  after(() => {
    mine.perform([remove]);
  });
  after(() => {
    mine.reload();
    mine.connect(0);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(note)?.props).toMatchObject({ x: 7 });
});
