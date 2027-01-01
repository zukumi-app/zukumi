import { expect, it } from 'vitest';
import type { Id } from './base.ts';
import type { ObjectOf } from './objects.ts';
import { labelNamesOf, uniqueLabels } from './label-names.ts';
import { arrangeInColumns, dealEvenly, offeredSortKeys, type SortFacts } from './sorting.ts';
import { noteObject, richText, testId } from './test-support/factories.ts';

type Note = ObjectOf<'note'>;

const [first, second, third, fourth] = [testId(1), testId(2), testId(3), testId(4)] as const;
const facts: SortFacts = { votes: new Map(), commonWords: new Set(), authorDisplay: 'always' };

function note(id: Id, props: Partial<Record<string, unknown>> = {}, text = ''): Note {
  const object = noteObject(id);
  if (object.kind !== 'note') throw new Error('The factory has to make a note');
  const field = object.texts['text'];
  if (field === undefined) throw new Error('A note has a text');
  return {
    ...object,
    props: { ...object.props, ...props },
    texts: { text: { ...field, content: richText(text) } },
  };
}

const labelled = (id: Id, ...labels: string[]): Note =>
  note(
    id,
    Object.fromEntries(labels.map((label, index) => [`labels/${testId(100 + index)}`, label])),
  );

it('NOT-11 AK1: with several colours should make a column for each in the order of the palette', () => {
  const notes = [
    note(first, { color: 'mint' }),
    note(second, { color: 'straw' }),
    note(third, { color: 'mint' }),
  ];

  expect(arrangeInColumns(notes, 'color', facts)).toEqual([
    { title: { type: 'color', color: 'straw' }, notes: [second] },
    { title: { type: 'color', color: 'mint' }, notes: [first, third] },
  ]);
});

it('NOT-11 AK1: with mixed colours should give each a column after those of the palette', () => {
  const notes = [
    note(first, { color: '#1a2b3c' }),
    note(second, { color: 'mint' }),
    note(third, { color: '#1a2b3c' }),
  ];

  expect(arrangeInColumns(notes, 'color', facts)).toEqual([
    { title: { type: 'color', color: 'mint' }, notes: [second] },
    { title: { type: 'color', color: '#1a2b3c' }, notes: [first, third] },
  ]);
});

it('NOT-08 AK1: with the same label in other capitals should put the notes into one column', () => {
  const notes = [labelled(first, 'Küche'), labelled(second, 'kuche'), note(third)];

  expect(arrangeInColumns(notes, 'label', facts)).toEqual([
    { title: { type: 'label', label: 'Küche' }, notes: [first, second] },
    { title: { type: 'rest' }, notes: [third] },
  ]);
});

it('NOT-11 AK1: with several labels on a note should choose the most common one', () => {
  const notes = [labelled(first, 'Music', 'Food'), labelled(second, 'Food')];

  expect(arrangeInColumns(notes, 'label', facts)).toEqual([
    { title: { type: 'label', label: 'Food' }, notes: [first, second] },
  ]);
});

it('NOT-11 AK3: with a note without a writer should leave it out when sorting by person', () => {
  const [mira, jonas] = [testId(0xa1), testId(0xa2)];
  const notes = [
    note(first, { author: mira }),
    note(second, { author: null }),
    note(third, { author: jonas }),
    note(fourth, { author: mira }),
  ];

  expect(arrangeInColumns(notes, 'person', facts)).toEqual([
    { title: { type: 'person', person: mira }, notes: [first, fourth] },
    { title: { type: 'person', person: jonas }, notes: [third] },
  ]);
});

it('NOT-11 AK1: with votes should put the most chosen notes first', () => {
  const votes = new Map([
    [second, 3],
    [third, 3],
  ]);

  expect(
    arrangeInColumns([note(first), note(second), note(third)], 'votes', { ...facts, votes }),
  ).toEqual([
    { title: { type: 'votes', votes: 3 }, notes: [second, third] },
    { title: { type: 'votes', votes: 0 }, notes: [first] },
  ]);
});

it('NOT-11 AK4: with a word in common should suggest a group with that word', () => {
  const notes = [
    note(first, {}, 'Grill for the garden'),
    note(second, {}, 'More chairs'),
    note(third, {}, 'Who brings the grill?'),
  ];

  expect(arrangeInColumns(notes, 'keyword', facts)).toEqual([
    { title: { type: 'keyword', word: 'Grill' }, notes: [first, third] },
    { title: { type: 'rest' }, notes: [second] },
  ]);
});

it('NOT-11 AK4: with nothing but short or common words in common should suggest no group', () => {
  const notes = [note(first, {}, 'we would dance'), note(second, {}, 'we would sing')];
  const commonWords = new Set(['would']);

  expect(arrangeInColumns(notes, 'keyword', { ...facts, commonWords })).toEqual([
    { title: { type: 'rest' }, notes: [first, second] },
  ]);
});

it('with no notes should make no column', () => {
  expect(arrangeInColumns([], 'keyword', facts)).toEqual([]);
});

it('with labels on a note should read only those that are left', () => {
  const object = note(first, { 'labels/a': 'Food', 'labels/b': null, 'labels/c': 'food' });

  expect(labelNamesOf(object)).toEqual(['Food']);
});

it('NOT-08 AK1: with the same label twice should keep the first way of writing it', () => {
  expect(uniqueLabels(['Straße', 'Garden', 'STRASSE'])).toEqual(['Straße', 'Garden']);
});

it('NOT-12 AK1: with seven notes for three targets should deal them as evenly as possible', () => {
  const notes = Array.from({ length: 7 }, (_empty, index) => testId(index));

  const dealt = dealEvenly(notes, ['a', 'b', 'c'], (items) => [...items].reverse());

  expect([...dealt.values()].map(({ length }) => length).toSorted((a, b) => a - b)).toEqual([
    2, 2, 3,
  ]);
  expect([...dealt.values()].flat().toSorted()).toEqual(notes);
  expect([...dealt.keys()]).toEqual(['a', 'b', 'c']);
});

it('with nobody to deal to should deal nothing', () => {
  expect(dealEvenly([first], [], (items) => [...items]).size).toBe(0);
});

it('NOT-11 AK3: with names never shown should neither offer nor carry out sorting by person', () => {
  const never = { ...facts, authorDisplay: 'never' } as const;

  const offered = offeredSortKeys(never);
  const columns = arrangeInColumns([note(first, { author: testId(20) })], 'person', never);

  expect(offered).not.toContain('person');
  expect(columns).toEqual([]);
});

it.each(['on_hover', 'always'] as const)(
  'NOT-11 AK1: with names shown "%s" should offer sorting by person',
  (authorDisplay) => {
    expect(offeredSortKeys({ ...facts, authorDisplay })).toContain('person');
  },
);

it('NOT-11 AK1: with votes should offer sorting by them, and without any not', () => {
  const [without, withVotes] = [new Map<Id, number>(), new Map([[first, 1]])].map((votes) =>
    offeredSortKeys({ ...facts, votes }),
  );

  expect(without).not.toContain('votes');
  expect(withVotes).toContain('votes');
});
