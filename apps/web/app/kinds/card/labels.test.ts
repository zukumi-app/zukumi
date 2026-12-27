import { kinds, type ObjectOf } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../../board/test-support';
import { addLabel, mostLabels, removeLabel } from './labels';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

function cardWith(...labels: string[]): ObjectOf<'card'> {
  const props = Object.fromEntries(labels.map((name, index) => [`labels/${id(index)}`, name]));
  return boardObject('card', props) as unknown as ObjectOf<'card'>;
}

it('OBJ-09: with a new label should add it without spaces around it', () => {
  const operation = addLabel(cardWith('Bau'), '  Garten  haus ', id(9));

  expect(operation).toMatchObject({ props: { [`labels/${id(9)}`]: 'Garten haus' } });
});

it.each([
  ['nothing written', ['Bau'], ' '],
  ['a label the card already has', ['Bau'], 'BAU'],
  ['one label too many', Array.from({ length: mostLabels }, (_, index) => `${index}`), 'x'],
])('OBJ-09: with %s should add nothing', (_case, labels, name) => {
  expect(addLabel(cardWith(...labels), name, id(99))).toBeNull();
});

it('OBJ-09: with as many labels as the interface allows should fit what the board accepts', () => {
  expect(kinds.card.collections.labels?.most).toBe(mostLabels);
});

it('OBJ-09: with a label removed should clear only this one', () => {
  expect(removeLabel(cardWith('Bau'), id(0))).toMatchObject({
    props: { [`labels/${id(0)}`]: null },
  });
});
