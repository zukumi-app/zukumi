import type { BoardObject, DocumentView } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { newId } from '../connection/test-support';
import type { Note } from './column-plan';
import {
  addLabel,
  labelsOnBoard,
  mostLabels,
  removeLabel,
  sharedLabels,
  suggestedLabels,
} from './labels';

function noteWith(...labels: string[]): Note {
  const props = Object.fromEntries(labels.map((label) => [`labels/${newId()}`, label]));
  return boardObject('note', props, { id: newId() }) as Note;
}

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
    ...Array.from({ length: mostLabels }, (_, index) => `Label ${String(index)}`),
  );

  expect(addLabel([full], 'One more', [], newId)).toEqual([]);
});

it('with nothing but spaces typed should add nothing', () => {
  expect(addLabel([noteWith()], '  ', [], newId)).toEqual([]);
});

it('with a label removed should take it from every note that has it', () => {
  const [first, second] = [noteWith('Food'), noteWith('Music')];

  const operations = removeLabel([first, second], 'food');

  expect(operations).toHaveLength(1);
  expect(operations[0]).toMatchObject({ op: 'set', object: first.id });
});
