import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { emptyTextField, type RichText } from '../rich-text.ts';
import type { HiddenNote } from '../round.ts';
import { createNote, richText, testId } from '../test-support/factories.ts';
import { without } from '../typed-object.ts';
import { createHiddenNotes, type HiddenNotes, type WaitingHiddenNote } from './hidden-notes.ts';

const round = testId(0x501);
const [note, other] = [testId(1), testId(2)];
const surroundings = { order: 'W00000', textField: fieldWith };

function fieldWith(content: RichText, id: string) {
  return { ...emptyTextField(id), content };
}

function move(notes: HiddenNotes, x: number): WaitingHiddenNote['origin'] {
  return notes.apply(round, [{ op: 'set', object: note, props: { x } }], [])[0]?.origin;
}

function withNote(): HiddenNotes {
  const notes = createHiddenNotes(randomUUID);
  notes.apply(round, [createNote(note, {})], []);
  return notes;
}

it('WRK-04 AK7: with a version confirmed should name it as the one the next continues', () => {
  const notes = withNote();
  const first = notes.waiting()[0]?.origin;

  notes.receiveResults([{ id: note, version: 1, status: 'saved', place: null }]);

  expect(first?.base).toBe(0);
  expect(move(notes, 5)).toEqual({ writer: first?.writer, base: 1 });
});

it('WRK-05 AK2: with two notes should share no writer', () => {
  const [one, two] = createHiddenNotes(randomUUID).apply(
    round,
    [createNote(note, {}), createNote(other, {})],
    [],
  );

  expect(one?.origin?.writer).not.toBe(two?.origin?.writer);
});

it('WRK-04 AK7: with two pages going on from the same kept version should tell them apart', () => {
  const kept = withNote().waiting();
  const pages = [createHiddenNotes(randomUUID), createHiddenNotes(randomUUID)];
  for (const page of pages) page.receiveWaiting(kept, surroundings);

  const [one, two] = pages.map((page) => move(page, 5));

  const after = { writer: kept[0]?.origin?.writer, version: 1 };
  expect([one, two]).toMatchObject([
    { base: 0, after },
    { base: 0, after },
  ]);
  expect(one?.writer).not.toBe(two?.writer);
});

it('WRK-04 AK7: with a kept version sent again unchanged should keep its writer', () => {
  const kept = withNote().waiting();
  const page = createHiddenNotes(randomUUID);

  page.receiveWaiting(kept, surroundings);

  expect(page.waiting()[0]?.origin).toEqual(kept[0]?.origin);
});

function savedNote(version: number, text: string): HiddenNote {
  const look = { format: 'normal', scale: 1, color: 'straw' } as const;
  const place = { x: 0, y: 0 };
  return { round, id: note, version, place, look, content: richText(text), frame: null };
}

/** What a page has left that did not tell where its versions come from. */
function withoutOrigin(): HiddenNotes {
  const notes = createHiddenNotes(randomUUID);
  const draft = without(savedNote(5, 'left'), 'frame');
  notes.receiveWaiting([{ draft, wasSaved: true }], surroundings);
  return notes;
}

it('WRK-04 AK7: with a version saved before its answer was lost and replaced elsewhere should hand out nothing', () => {
  const notes = createHiddenNotes(randomUUID);
  const draft = without(savedNote(5, 'mine'), 'frame');
  const origin = { writer: testId(9), base: 4 };
  notes.receiveWaiting([{ draft, wasSaved: true, origin }], surroundings);

  notes.receiveSaved(round, [savedNote(6, 'theirs')], surroundings);
  notes.receiveResults([{ id: note, version: 5, status: 'outdated', place: null, wasSaved: true }]);
  notes.receiveSaved(round, [savedNote(6, 'theirs')], surroundings);

  expect(notes.waiting()).toEqual([]);
  expect(notes.takeLost()).toEqual([]);
});

it('WRK-04 AK7: with a version an older page has left should hand it out as soon as a higher one is there', () => {
  const notes = withoutOrigin();

  notes.receiveSaved(round, [savedNote(6, 'theirs')], surroundings);

  expect(notes.waiting()).toEqual([]);
  expect(notes.takeLost()).toHaveLength(1);
});
