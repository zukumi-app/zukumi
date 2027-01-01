import { randomUUID } from 'node:crypto';
import { without } from '../typed-object.ts';
import { expect, it } from 'vitest';
import type { Id } from '../base.ts';
import type { ObjectOf } from '../objects.ts';
import type { Operation } from '../operations.ts';
import { emptyTextField, plainText } from '../rich-text.ts';
import type { HiddenNote, HiddenResult } from '../round.ts';
import {
  createNote,
  noteObject,
  richText,
  testId,
  createKindOf,
} from '../test-support/factories.ts';
import {
  createHiddenNotes,
  isEmptyDraft,
  type HiddenNotes,
  type HiddenNoteSurroundings,
} from './hidden-notes.ts';
import type { DocumentView } from './index.ts';
import type { OwnText } from './queue.ts';

const round = testId(0x501);
const note = testId(1);
const other = testId(2);
const frame = testId(3);

const anyId: unknown = expect.any(String);

const surroundings: HiddenNoteSurroundings = {
  order: 'W00000',
  textField: (content, id) => ({ ...emptyTextField(id), content }),
};

function boardWith(...ids: Id[]): DocumentView {
  const objects = new Map(ids.map((id) => [id, noteObject(id)]));
  return { size: objects.size, get: (id) => objects.get(id), ids: () => objects.keys() };
}

function noteAt(x: number): ObjectOf<'note'> {
  const object = noteObject(note, { x });
  if (object.kind !== 'note') throw new Error('The test asks for a note');
  return object;
}

function savedNote(change: Partial<HiddenNote> = {}): HiddenNote {
  return {
    round,
    id: note,
    version: 1,
    place: { x: 10, y: 20 },
    look: { format: 'wide', scale: 1.4, color: 'straw' },
    content: richText('mine'),
    frame,
    ...change,
  };
}

function answer(change: Partial<HiddenResult> = {}): HiddenResult {
  return { id: note, version: 1, status: 'saved', place: null, ...change };
}

const typing: Operation = {
  op: 'text',
  object: note,
  field: 'text',
  generation: note,
  update: 'AAA=',
};
const move: Operation = { op: 'set', object: note, props: { x: 300 } };

function ownText(content: string): OwnText {
  return { object: note, field: 'text', content: richText(content) };
}

function withNewNote(): HiddenNotes {
  const notes = createHiddenNotes(randomUUID);
  notes.apply(round, [createNote(note, { x: 5, color: 'straw' }), typing], [ownText('first')]);
  return notes;
}

function textIn(notes: HiddenNotes): string {
  const text = notes.over(boardWith()).get(note)?.texts['text'];
  return text === undefined ? '' : plainText(text.content);
}

it('WRK-04 AK8: with a new note should make one version with its place, look and text', () => {
  const notes = createHiddenNotes(randomUUID);

  const versions = notes.apply(
    round,
    [createNote(note, { x: 5, format: 'wide' }), typing],
    [ownText('first')],
  );

  expect(versions).toEqual([
    {
      draft: {
        round,
        id: note,
        version: 1,
        place: { x: 5, y: 0 },
        look: { format: 'wide', scale: 1, color: 'straw' },
        content: richText('first'),
      },
      wasSaved: false,
      sent: [{ version: 1, content: richText('first') }],
      origin: { writer: anyId, base: 0 },
    },
  ]);
});

it('WRK-04 AK2: with a hidden note should name neither its layer nor its frame to the server', () => {
  const [version] = createHiddenNotes(randomUUID).apply(
    round,
    [createNote(note, { parent: frame })],
    [],
  );

  expect(Object.keys(version?.draft ?? {}).toSorted()).toEqual([
    'content',
    'id',
    'look',
    'place',
    'round',
    'version',
  ]);
});

it('with another change should raise the version and keep the text', () => {
  const notes = withNewNote();

  const [version] = notes.apply(round, [move], []);

  expect(version?.draft).toMatchObject({
    version: 2,
    place: { x: 300, y: 0 },
    content: richText('first'),
  });
});

it('with an own note over its sheet should show the note once', () => {
  const notes = withNewNote();

  const view = notes.over(boardWith(note, other));

  expect(view.size).toBe(2);
  expect([...view.ids()].toSorted()).toEqual([note, other]);
  expect(view.get(note)?.props.x).toBe(5);
});

it('with a deleted note should hide its sheet and send a version without content', () => {
  const notes = withNewNote();

  const [version] = notes.apply(round, [{ op: 'delete', object: note }], []);

  const view = notes.over(boardWith(note, other));
  expect(version?.draft.content).toBeNull();
  expect(view.get(note)).toBeUndefined();
  expect(view.size).toBe(1);
  expect([...view.ids()]).toEqual([other]);
});

it('with a deleted note restored should bring the text back', () => {
  const notes = withNewNote();
  notes.apply(round, [{ op: 'delete', object: note }], []);

  const [version] = notes.apply(round, [{ op: 'restore', object: note }], []);

  expect(version?.draft).toMatchObject({ version: 3, content: richText('first') });
});

it('with a conversion should leave the note as it is', () => {
  const notes = withNewNote();

  const versions = notes.apply(round, [{ op: 'convert', object: note, kind: 'shape' }], []);

  expect(versions).toEqual([]);
  expect(notes.over(boardWith()).get(note)?.kind).toBe('note');
});

it('with an unknown note or invalid properties should make no version', () => {
  const invalid = createKindOf(other, 'note', { x: Number.NaN });

  const versions = createHiddenNotes(randomUUID).apply(round, [move, invalid], []);

  expect(versions).toEqual([]);
});

it('WRK-04 AK7: with notes saved before a reload should show them again', () => {
  const notes = createHiddenNotes(randomUUID);

  const changed = notes.receiveSaved(round, [savedNote()], surroundings);

  expect(changed).toEqual(new Set([note]));
  expect(textIn(notes)).toBe('mine');
  expect(notes.over(boardWith()).get(note)?.props).toMatchObject({
    x: 10,
    y: 20,
    scale: 1.4,
    order: 'W00000',
    parent: frame,
  });
  expect(notes.waiting()).toEqual([]);
});

it('WRK-04 AK7: with a newer version waiting should keep it instead of the saved one', () => {
  const notes = createHiddenNotes(randomUUID);
  const draft = without(savedNote({ version: 2, content: richText('newer') }), 'frame');
  notes.receiveWaiting([{ draft, wasSaved: false }], surroundings);

  notes.receiveSaved(round, [savedNote()], surroundings);

  expect(textIn(notes)).toBe('newer');
  expect(notes.waiting()).toEqual([{ draft, wasSaved: true }]);
});

it('with a newer version from another tab should show that one', () => {
  const notes = createHiddenNotes(randomUUID);
  notes.receiveSaved(round, [savedNote()], surroundings);

  notes.receiveSaved(round, [savedNote({ version: 4, content: richText('later') })], surroundings);

  expect(textIn(notes)).toBe('later');
});

it('with a saved note missing in the list should take it away', () => {
  const notes = createHiddenNotes(randomUUID);
  notes.receiveSaved(round, [savedNote()], surroundings);

  const changed = notes.receiveSaved(round, [], surroundings);

  expect(changed).toEqual(new Set([note]));
  expect(notes.has(note)).toBe(false);
});

it('with a waiting deletion from before a reload should keep the note away', () => {
  const notes = createHiddenNotes(randomUUID);
  const draft = without(savedNote({ version: 2, content: null }), 'frame');

  notes.receiveWaiting([{ draft, wasSaved: true }], surroundings);

  expect(notes.over(boardWith(note)).get(note)).toBeUndefined();
  expect(notes.waiting()).toEqual([{ draft, wasSaved: true }]);
});

it('with a note the server did not show to everybody should hide it with all it contains', () => {
  const notes = createHiddenNotes(randomUUID);
  const refused = noteAt(7);

  const [version] = notes.adopt(round, [refused]);

  expect(version).toMatchObject({ draft: { round, id: note, version: 1, place: { x: 7, y: 0 } } });
  expect(notes.has(note)).toBe(true);
});

it('with the latest version saved should have nothing waiting', () => {
  const notes = withNewNote();

  notes.receiveResults([answer()]);

  expect(notes.waiting()).toEqual([]);
});

it('with an earlier version saved should still wait for the later one', () => {
  const notes = withNewNote();
  notes.apply(round, [move], []);

  notes.receiveResults([answer()]);

  expect(notes.waiting()).toMatchObject([{ draft: { version: 2 }, wasSaved: true }]);
});

it('WRK-04 AK8: with another place from the server should move the note there', () => {
  const notes = withNewNote();

  const { changed } = notes.receiveResults([answer({ place: { x: 90, y: 80 } })]);

  expect(changed).toEqual(new Set([note]));
  expect(notes.over(boardWith()).get(note)?.props).toMatchObject({ x: 90, y: 80 });
});

it('with a place for an earlier version should leave the note where the person has moved it', () => {
  const notes = withNewNote();
  notes.apply(round, [move], []);

  const { changed } = notes.receiveResults([answer({ place: { x: 90, y: 80 } })]);

  expect(changed.size).toBe(0);
  expect(notes.over(boardWith()).get(note)?.props.x).toBe(300);
});

it('with a version that comes after the reveal should report it and keep it in view', () => {
  const notes = withNewNote();

  const { refused } = notes.receiveResults([answer({ status: 'round_over' })]);

  expect(refused).toMatchObject([
    { status: 'round_over', wasSaved: false, draft: { content: richText('first') } },
  ]);
  expect(textIn(notes)).toBe('first');
});

it('with the same refusal again should report it once', () => {
  const notes = withNewNote();
  notes.receiveResults([answer({ status: 'round_over' })]);

  const { refused } = notes.receiveResults([answer({ status: 'round_over' })]);

  expect(refused).toEqual([]);
});

it('with a repeated version that is outdated should count it as done', () => {
  const notes = withNewNote();

  const { refused } = notes.receiveResults([answer({ status: 'outdated' })]);

  expect(refused).toEqual([]);
  expect(notes.waiting()).toEqual([]);
});

it('with an answer for an unknown note should do nothing', () => {
  const { changed, refused } = createHiddenNotes(randomUUID).receiveResults([answer()]);

  expect(changed.size).toBe(0);
  expect(refused).toEqual([]);
});

it('WRK-06 AK3: with the round over should forget what is saved and keep what waits', () => {
  const notes = createHiddenNotes(randomUUID);
  notes.receiveSaved(round, [savedNote({ id: other })], surroundings);
  notes.apply(round, [createNote(note)], []);

  const gone = notes.forget();

  expect(gone).toEqual(new Set([other]));
  expect(notes.waiting()).toHaveLength(1);
});

it('WRK-04 AK7: with the round going on should forget only the notes of others', () => {
  const notes = createHiddenNotes(randomUUID);
  notes.receiveSaved(round, [savedNote()], surroundings);
  const before = notes.forget(round);

  const gone = notes.forget(testId(0x502));

  expect([...before]).toEqual([]);
  expect([...gone]).toEqual([note]);
});

it('WRK-04 AK7: with a note confirmed while the list was on its way should keep the note', () => {
  const notes = createHiddenNotes(randomUUID);
  notes.receiveSaved(round, [savedNote(), savedNote({ id: other })], surroundings);

  const changed = notes.receiveSaved(round, [], surroundings, new Set([note]));

  expect([...changed]).toEqual([other]);
  expect(notes.has(note)).toBe(true);
});

it('with a note dropped should show what the board has', () => {
  const notes = withNewNote();

  notes.drop(note);

  expect(notes.over(boardWith()).get(note)).toBeUndefined();
});

it('with only spaces should count as empty', () => {
  const draft = without(savedNote({ content: richText(' ') }), 'frame');

  expect(isEmptyDraft(draft)).toBe(true);
});

it('with a deletion should count as empty', () => {
  const draft = without(savedNote({ content: null }), 'frame');

  expect(isEmptyDraft(draft)).toBe(true);
});

it('with text should not count as empty', () => {
  const draft = without(savedNote(), 'frame');

  expect(isEmptyDraft(draft)).toBe(false);
});

/** Two tabs have written under the same number, and the other one was faster. */
function beaten(own: string): HiddenNotes {
  const notes = createHiddenNotes(randomUUID);
  notes.receiveSaved(round, [savedNote({ version: 4 })], surroundings);
  notes.apply(round, [typing], [ownText(own)]);
  notes.receiveResults([answer({ version: 5, status: 'outdated' })]);
  return notes;
}

const theirs = savedNote({ version: 5, content: richText('theirs') });

/** The list arrives before the answer, and once more with it. */
function refuse(notes: HiddenNotes, saved: HiddenNote, version: number): void {
  notes.receiveSaved(round, [saved], surroundings);
  notes.receiveResults([answer({ version, status: 'outdated' })]);
  notes.receiveSaved(round, [saved], surroundings);
}

it('WRK-04 AK7: with another text saved under the same number should show that one and hand out the own', () => {
  const notes = beaten('mine and more');
  const before = notes.isBeaten(note);

  notes.receiveSaved(round, [theirs], surroundings);

  expect(before).toBe(true);
  expect(notes.isBeaten(note)).toBe(false);
  expect(textIn(notes)).toBe('theirs');
  const lost = notes.takeLost();
  expect(lost.map(({ texts }) => plainText(texts['text']?.content ?? richText('')))).toEqual([
    'mine and more',
  ]);
  expect(notes.takeLost()).toEqual([]);
});

it('WRK-04 AK7: with the same text saved under the same number should lose nothing', () => {
  const notes = beaten('theirs');

  notes.receiveSaved(round, [theirs], surroundings);

  expect(notes.takeLost()).toEqual([]);
  expect(notes.isBeaten(note)).toBe(false);
});

it('WRK-04 AK7: with the person writing on after another tab was faster should show the other text and hand out the own', () => {
  const notes = beaten('mine');
  notes.apply(round, [typing], [ownText('mine and more')]);

  refuse(notes, theirs, 6);

  expect(textIn(notes)).toBe('theirs');
  expect(notes.waiting()).toEqual([]);
  expect(
    notes.takeLost().map(({ texts }) => plainText(texts['text']?.content ?? richText(''))),
  ).toEqual(['mine and more']);
});

/** Written without a connection, while another device has saved more versions. */
function overtaken(...changes: Parameters<HiddenNotes['apply']>[1]): HiddenNotes {
  const notes = createHiddenNotes(randomUUID);
  notes.receiveSaved(round, [savedNote({ version: 4 })], surroundings);
  notes.apply(round, changes, [ownText('written offline')]);
  return notes;
}

it('WRK-04 AK7: with a higher version saved while the own one waits should show that one and hand out the own', () => {
  const notes = overtaken(typing);

  refuse(notes, { ...theirs, version: 6 }, 5);

  expect(textIn(notes)).toBe('theirs');
  expect(notes.waiting()).toEqual([]);
  expect(
    notes.takeLost().map(({ texts }) => plainText(texts['text']?.content ?? richText(''))),
  ).toEqual(['written offline']);
});

it('WRK-04 AK7: with a higher version that goes on from the waiting one should hand out nothing', () => {
  const notes = overtaken(typing);
  const more = savedNote({ version: 6, content: richText('written offline and online') });

  refuse(notes, more, 5);

  expect(notes.takeLost()).toEqual([]);
});

it('WRK-04 AK7: with a higher version saved while the own deletion waits should show that one', () => {
  const notes = overtaken({ op: 'delete', object: note });

  refuse(notes, { ...theirs, version: 6 }, 5);

  expect(textIn(notes)).toBe('theirs');
  expect(notes.takeLost()).toEqual([]);
});

it.each([
  ['the list before the answer', false],
  ['the answer before the list', true],
])(
  'WRK-04 AK7: with a note only moved while its text was replaced elsewhere should not hand out the old text, with %s',
  (_case, isAnswered) => {
    const notes = createHiddenNotes(randomUUID);
    notes.receiveSaved(round, [savedNote({ version: 4 })], surroundings);
    notes.apply(round, [move], []);
    const saved = { ...theirs, version: 6 };
    if (!isAnswered) notes.receiveSaved(round, [saved], surroundings);
    notes.receiveResults([answer({ version: 5, status: 'outdated' })]);

    notes.receiveSaved(round, [saved], surroundings);

    expect(textIn(notes)).toBe('theirs');
    expect(notes.takeLost()).toEqual([]);
  },
);

it('WRK-04 AK7: with a note moved after its text was changed should still hand out that text', () => {
  const notes = overtaken(typing);
  notes.apply(round, [move], []);

  refuse(notes, { ...theirs, version: 7 }, 6);

  expect(notes.takeLost()).toHaveLength(1);
});

it('WRK-04 AK7: with a note moved after a reload should hand out its text, because it may be new', () => {
  const [waiting] = overtaken(typing).waiting();
  if (waiting === undefined) throw new Error('Nothing waits');
  const notes = createHiddenNotes(randomUUID);
  notes.receiveWaiting([waiting], surroundings);
  notes.apply(round, [move], []);

  refuse(notes, { ...theirs, version: 7 }, 6);

  expect(notes.takeLost()).toHaveLength(1);
});
