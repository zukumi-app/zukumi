import { kinds, type BoardObject, type DocumentView } from '@zukumi/model';
import { expect, it } from 'vitest';
import { newId } from '../connection/test-support';
import {
  addLabel,
  hasLabel,
  labelsOnBoard,
  mostLabels,
  removeLabel,
  sharedLabels,
  suggestedLabels,
  type Labelled,
} from './labels';
import { objectOf } from './test-support';

const labelProps = (labels: readonly string[]): Record<`labels/${string}`, string> =>
  Object.fromEntries(labels.map((label) => [`labels/${newId()}`, label]));
const noteWith = (...labels: string[]): Labelled =>
  objectOf('note', labelProps(labels), { id: newId() });
const cardWith = (...labels: string[]): Labelled =>
  objectOf('card', labelProps(labels), { id: newId() });

function viewOf(...objects: BoardObject[]): DocumentView {
  const all = new Map(objects.map((object) => [object.id, object]));
  return { size: all.size, get: (id) => all.get(id), ids: () => all.keys() };
}

it('with several notes should show the labels all of them have', () => {
  const notes = [noteWith('Food', 'Music'), noteWith('food')];

  expect(sharedLabels(notes)).toEqual(['Food']);
});

it('NOT-08 AK1: with labels on the board should suggest the most common first', () => {
  const view = viewOf(noteWith('Music'), noteWith('Food'), noteWith('food'));

  expect(labelsOnBoard(view)).toEqual(['Food', 'Music']);
});

it('NOT-08 AK1: with some letters typed should suggest what contains them and is not there yet', () => {
  expect(suggestedLabels(['Garden', 'Gäste', 'Food'], ['Garden'], 'GA')).toEqual(['Gäste']);
});

it('NOT-08 AK1: with a known label in other capitals should take the known way of writing it', () => {
  const note = noteWith();

  const [operation] = addLabel([note], ' food ', ['Food'], () => 'new');

  expect(operation).toEqual({ op: 'set', object: note.id, props: { 'labels/new': 'Food' } });
});

it('NOT-08 AK1: with a note that has the label already should add no second one', () => {
  const [has, lacks] = [noteWith('Food'), noteWith()];

  const operations = addLabel([has, lacks], 'FOOD', [], newId);

  expect(operations.map(({ object }) => object)).toEqual([lacks.id]);
});

it('with the most labels a note can have should add none', () => {
  const full = noteWith(
    ...Array.from(Array(mostLabels).keys(), (index) => `Label ${String(index)}`),
  );

  expect(addLabel([full], 'One more', [], newId)).toEqual([]);
});

it.each([' garden  house ', 'GARDEN HOUSE'])(
  'NOT-08 AK1: with "%s" typed should find the label that is there already',
  (typed) => {
    expect(hasLabel(['Garden house'], typed)).toBe(true);
    expect(hasLabel(['Garden'], typed)).toBe(false);
  },
);

it('with nothing but spaces typed should add nothing', () => {
  expect(addLabel([noteWith()], '  ', [], newId)).toEqual([]);
});

it('with a label removed should take it from every note that has it', () => {
  const [first, second] = [noteWith('Food'), noteWith('Music')];

  const operations = removeLabel([first, second], 'food');

  expect(operations).toHaveLength(1);
  expect(operations[0]).toMatchObject({ op: 'set', object: first.id });
});

it('OBJ-09: with several cards and a note should give the label to those without it', () => {
  const [card, other, note] = [cardWith('Garden'), cardWith(), noteWith()];

  const operations = addLabel([card, other, note], 'garden', ['Garden'], newId);

  expect(operations.map((each) => each.op === 'set' && each.object)).toEqual([other.id, note.id]);
  expect(operations.map((each) => each.op === 'set' && Object.values(each.props))).toEqual([
    ['Garden'],
    ['Garden'],
  ]);
});

it('OBJ-09: with a label removed from several cards should clear only this one', () => {
  const cards = [cardWith('Garden', 'Food'), cardWith('garden'), cardWith('Music')];

  const operations = removeLabel(cards, 'Garden');

  expect(operations.map((each) => each.op === 'set' && Object.values(each.props))).toEqual([
    [null],
    [null],
  ]);
});

it('OBJ-09: with spaces within a label should keep one of them', () => {
  const [added] = addLabel([cardWith()], '  Garden   house ', [], newId);

  expect(added?.op === 'set' && Object.values(added.props)).toEqual(['Garden house']);
});

it.each(['note', 'card'] as const)(
  'OBJ-09: with as many labels on a %s as the interface allows should fit what the board accepts',
  (kind) => {
    expect(kinds[kind].collections['labels']?.most).toBe(mostLabels);
  },
);
