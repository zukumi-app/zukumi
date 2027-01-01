import type { BoardObject, ObjectKind, PropsByKind, AnyObjectOf } from '@zukumi/model';
import { expect, it } from 'vitest';
import { csvFile } from './csv-file';
import { boardObject } from '../board/test-support';

const words = (key: string) => key.split('.').at(-1) ?? '';

const jonas = '00000000-0000-4000-8000-000000000001';
const names = new Map([
  ['p', 'Mira Sandhoff'],
  [jonas, 'Jonas Perlich'],
]);

function object<K extends ObjectKind>(
  id: string,
  kind: K,
  props: Partial<PropsByKind[K]>,
  text: string,
): AnyObjectOf<K> {
  return boardObject(kind, props, { id, text });
}

function linesOf(...objects: BoardObject[]): string[] {
  const facts = {
    get: (id: string) => objects.find((one) => one.id === id),
    votes: new Map([['a', 1200]]),
  };
  const nameOf = (person: string) => names.get(person) ?? '';
  return csvFile(objects, facts, words, nameOf).split('\r\n');
}

it('SVE-07 AK1, SPR-01 AK1: with a board should name the columns in the first line', () => {
  expect(linesOf()[0]).toBe(
    '\uFEFF"kind","text","description","frame","color","labels","votes","assignee","due","done"',
  );
});

it('SPR-05 AK1: with numbers and days should write them the same in every language', () => {
  const card: Partial<PropsByKind['card']> = {
    color: 'mint',
    assignee: 'p',
    due: '2027-01-31',
    done: false,
    'labels/1': 'Dach',
    'labels/2': 'Eilt',
  };

  const [, line] = linesOf(object('a', 'card', card, 'Dach decken'));

  expect(line).toBe(
    '"card","Dach decken","","","mint","Dach, Eilt","1200","Mira Sandhoff","2027-01-31","no"',
  );
});

it('SVE-07 AK1: with a picture should give the words that describe it and leave the rest empty', () => {
  const [, line] = linesOf(object('b', 'image', { alternative: 'Plan der Halle' }, ''));

  expect(line).toBe('"image","Plan der Halle","","","","","","","",""');
});

it('SVE-07 AK1: with somebody in charge whose name is gone should leave the cell empty', () => {
  const card: Partial<PropsByKind['card']> = {
    color: 'mint',
    assignee: 'x',
    due: null,
    done: true,
  };

  const [, line] = linesOf(object('b', 'card', card, 'Dach'));

  expect(line).toBe('"card","Dach","","","mint","","","","","yes"');
});

it('SVE-07 AK1: with several people in charge should name all of them in one cell', () => {
  const note = { assignee: 'p', [`assignees/${jonas}`]: { rank: 'V00000' } };

  const [, line] = linesOf(object('b', 'note', note, 'Dach'));

  expect(line).toContain('"Mira Sandhoff, Jonas Perlich"');
});
