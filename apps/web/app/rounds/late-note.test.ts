import { emptyTextField, type BoardObject, type DocumentView } from '@zukumi/model';
import { expect, it } from 'vitest';
import type { StoredHiddenNote } from './hidden-storage';
import { lateStep } from './late-note';

const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';

function contentOf(text: string) {
  return {
    type: 'doc' as const,
    content: [
      text === ''
        ? { type: 'paragraph' as const }
        : { type: 'paragraph' as const, content: [{ type: 'text' as const, text }] },
    ],
  };
}

function lateNote(change: Partial<StoredHiddenNote> = {}, text = 'latest'): StoredHiddenNote {
  return {
    draft: {
      round: '00000000-0000-4000-8000-0000000000f1',
      id,
      version: 2,
      place: { x: 0, y: 0 },
      look: { format: 'normal', scale: 1, color: 'straw' },
      content: contentOf(text),
    },
    wasSaved: false,
    names: 'shown',
    createdAt: 0,
    addedAs: null,
    ...change,
  };
}

function noteWith(text: string, object = id, changedSeqs: Record<string, number> = {}) {
  return {
    id: object,
    kind: 'note',
    texts: { text: { ...emptyTextField(object), content: contentOf(text) } },
    createdSeq: 5,
    changedSeqs,
  } as unknown as BoardObject;
}

function boardWith(...objects: BoardObject[]): DocumentView {
  const all = new Map(objects.map((object) => [object.id, object]));
  return { size: all.size, get: (key) => all.get(key), ids: () => all.keys() };
}

it('with a new note should ask', () => {
  expect(lateStep(lateNote(), boardWith())).toEqual({ type: 'ask' });
});

it('with an empty new note should do nothing', () => {
  expect(lateStep(lateNote({}, ' '), boardWith())).toEqual({ type: 'nothing' });
});

it('with the same text already on the board should do nothing', () => {
  const board = boardWith(noteWith('latest', other));

  expect(lateStep(lateNote({ names: 'anonymous' }), board)).toEqual({ type: 'nothing' });
});

it.each(['shown', 'withheld', 'anonymous'] as const)(
  'WRK-06 AK2: with names %s and the note added although the answer was lost should do nothing',
  (names) => {
    const board = boardWith(noteWith('latest', other));

    expect(lateStep(lateNote({ names, addedAs: other }), board)).toEqual({ type: 'nothing' });
  },
);

it('with an untouched revealed version should replace it', () => {
  const revealed = noteWith('earlier');

  expect(lateStep(lateNote({ wasSaved: true }), boardWith(revealed))).toEqual({
    type: 'replace',
    note: revealed,
  });
});

it('with a revealed version somebody has changed should keep the own text', () => {
  const board = boardWith(noteWith('changed', id, { 'text:text': 9 }));

  expect(lateStep(lateNote({ wasSaved: true }), board)).toEqual({ type: 'keep', cause: 'changed' });
});

it('with a revealed version somebody has deleted should keep the own text', () => {
  expect(lateStep(lateNote({ wasSaved: true }), boardWith())).toEqual({
    type: 'keep',
    cause: 'deleted',
  });
});

it('with a note deleted too late should delete the revealed version', () => {
  const board = boardWith(noteWith('earlier'));

  expect(lateStep(lateNote({ wasSaved: true }, ''), board)).toEqual({ type: 'delete' });
});

it('with a note deleted too late that somebody has changed should leave it', () => {
  const board = boardWith(noteWith('changed', id, { 'text:text': 9 }));

  expect(lateStep(lateNote({ wasSaved: true }, ''), board)).toEqual({ type: 'nothing' });
});

it('with somebody else having written the same text should still replace the own note', () => {
  const revealed = noteWith('earlier');
  const board = boardWith(revealed, noteWith('latest', other));

  const step = lateStep(lateNote({ wasSaved: true }), board);

  expect(step).toEqual({ type: 'replace', note: revealed });
});

it('WRK-05 AK3: with names withheld should ask instead of changing the note by itself', () => {
  const late = lateNote({ wasSaved: true, names: 'withheld' });

  expect(lateStep(late, boardWith(noteWith('earlier')))).toEqual({ type: 'ask' });
});

it('with names withheld and the note deleted by somebody should ask as well', () => {
  const late = lateNote({ wasSaved: true, names: 'withheld' });

  expect(lateStep(late, boardWith())).toEqual({ type: 'ask' });
});

it('with an anonymous note deleted too late should tell the person', () => {
  const late = lateNote({ wasSaved: true, names: 'anonymous' }, '');

  expect(lateStep(late, boardWith())).toEqual({ type: 'ask' });
});
