import type { Operation } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../../board/test-support';
import { sortedStack } from './sorted-stack';
import type { StackedNote } from './stacked-notes';

const facts = { votes: new Map<string, number>(), authorDisplay: 'always' } as const;
const note = (id: string, props: object = {}) => boardObject('note', props, { id }) as StackedNote;

/** The notes as they lie afterwards, the top one first. */
function fromTop(operations: readonly Operation[]): string[] {
  return operations
    .flatMap((each) =>
      each.op === 'set' ? { id: each.object, rank: String(each.props.rank) } : [],
    )
    .toSorted((a, b) => (a.rank < b.rank ? -1 : 1))
    .map(({ id }) => id);
}

it('NOT-10 AK2: with notes sorted by colour should put the same colours together', () => {
  const notes = [
    note('a', { color: 'mint' }),
    note('b', { color: 'straw' }),
    note('c', { color: 'mint' }),
  ];

  expect(fromTop(sortedStack(notes, 'color', facts))).toEqual(['b', 'a', 'c']);
});

it('NOT-10 AK2: with notes sorted by label should put the most common label on top and those without at the bottom', () => {
  const notes = [
    note('a'),
    note('b', { 'labels/1': 'Music' }),
    note('c', { 'labels/2': 'Food' }),
    note('d', { 'labels/2': 'Food' }),
  ];

  expect(fromTop(sortedStack(notes, 'label', facts))).toEqual(['c', 'd', 'b', 'a']);
});

it('NOT-10 AK2: with notes sorted by votes should put the most chosen note on top', () => {
  const votes = new Map([
    ['b', 1],
    ['c', 3],
  ]);

  const operations = sortedStack([note('a'), note('b'), note('c')], 'votes', { ...facts, votes });

  expect(fromTop(operations)).toEqual(['c', 'b', 'a']);
});

it('NOT-10 AK2: with notes sorted by person should keep those without a writer at the bottom', () => {
  const notes = [
    note('a', { author: null }),
    note('b', { author: 'mira' }),
    note('c', { author: 'tom' }),
    note('d', { author: 'mira' }),
  ];

  expect(fromTop(sortedStack(notes, 'person', facts))).toEqual(['b', 'd', 'c', 'a']);
});
