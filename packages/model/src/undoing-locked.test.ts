import { expect, it } from 'vitest';
import type { Operation } from './operations.ts';
import { createNote, testId } from './test-support/factories.ts';
import { together } from './test-support/together.ts';

const note = testId(1);
const set = (props: Record<string, unknown>): Operation => ({ op: 'set', object: note, props });

it('ZFL-13 AK2: with a note somebody has locked since should leave it at its place', () => {
  const { mine, theirs, after, seen } = together(createNote(note, { x: 0 }));
  after(() => {
    mine.perform([set({ x: 50 })]);
  });
  after(() => {
    theirs.perform([set({ locked: true })]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(note)?.props).toMatchObject({ x: 50, locked: true });
});

it('ZFL-13 AK2: with a note somebody locks at the same moment should leave it at its place', () => {
  const { mine, theirs, after, seen } = together(createNote(note, { x: 0 }));
  after(() => {
    mine.perform([set({ x: 50 })]);
  });

  after(() => {
    theirs.perform([set({ locked: true })]);
    theirs.connection?.deliverToServer();
    mine.undo();
  });

  expect(seen(note)?.props).toMatchObject({ x: 50, locked: true });
  expect(mine.client.get(note)?.props).toMatchObject({ x: 50, locked: true });
});

it('ZFL-13 AK2: with a note converted and locked at the same moment should leave it converted', () => {
  const { mine, theirs, after, seen } = together(createNote(note));
  after(() => {
    mine.perform([{ op: 'convert', object: note, kind: 'shape' }]);
  });

  after(() => {
    theirs.perform([set({ locked: true })]);
    theirs.connection?.deliverToServer();
    mine.undo();
  });

  expect(seen(note)).toMatchObject({ kind: 'shape', props: { locked: true } });
});

it('ZFL-13 AK2: with a note somebody has locked after undo should leave it on redo', () => {
  const { mine, theirs, after, seen } = together(createNote(note, { x: 0 }));
  after(() => {
    mine.perform([set({ x: 50 })]);
  });
  after(() => {
    mine.undo();
  });
  after(() => {
    theirs.perform([set({ locked: true })]);
  });

  after(() => {
    mine.redo();
  });

  expect(seen(note)?.props).toMatchObject({ x: 0, locked: true });
});

it('ZFL-13 AK1: with an own lock should take back the lock and then the movement', () => {
  const { mine, after, seen } = together(createNote(note, { x: 0 }));
  after(() => {
    mine.perform([set({ x: 50 })]);
  });
  after(() => {
    mine.perform([set({ locked: true })]);
  });

  after(() => {
    mine.undo();
    mine.undo();
  });

  expect(seen(note)?.props).toMatchObject({ x: 0, locked: false });
});
