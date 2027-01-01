import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { emptyTextField } from '../rich-text.ts';
import { createNote, richText, testId } from '../test-support/factories.ts';
import { createHiddenNotes, type HiddenNotes } from './hidden-notes.ts';

const round = testId(0x501);
const note = testId(1);

function write(notes: HiddenNotes, text: string): void {
  notes.apply(
    round,
    [{ op: 'text', object: note, field: 'text', generation: note, update: 'AAA=' }],
    [{ object: note, field: 'text', content: richText(text) }],
  );
}

function withNote(): HiddenNotes {
  const notes = createHiddenNotes(randomUUID);
  notes.apply(round, [createNote(note, {})], []);
  write(notes, 'first');
  return notes;
}

it('WRK-06 AK2: with an answer missing should remember the texts the server may have since the last confirmed one', () => {
  const notes = withNote();
  write(notes, 'second');
  notes.apply(round, [{ op: 'set', object: note, props: { x: 300 } }], []);
  write(notes, 'third');

  notes.receiveResults([{ id: note, version: 4, status: 'saved', place: null }]);

  expect(notes.waiting()[0]?.sent).toEqual([
    { version: 3, content: richText('second') },
    { version: 5, content: richText('third') },
  ]);
});

it('WRK-06 AK2: with the page loaded again should still remember what the server may have', () => {
  const before = withNote();
  const notes = createHiddenNotes(randomUUID);

  notes.receiveWaiting(before.waiting(), {
    order: 'W00000',
    textField: (content, id) => ({ ...emptyTextField(id), content }),
  });
  write(notes, 'second');

  expect(notes.waiting()[0]?.sent?.map(({ version }) => version)).toEqual([1, 2, 3]);
});
