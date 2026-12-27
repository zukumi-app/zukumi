import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { freeSizes, offeredSizes } from './font-sizes';

const free = boardObject('note', {}, { id: 'free' });
const limited = boardObject('note', { fontSizeLimit: 18 }, { id: 'limited' });
const shape = boardObject('shape');

it('NOT-04 AK5: with several notes should offer one size for all of them', () => {
  expect(offeredSizes([free, free, shape])).toEqual(['even_sizes']);
  expect(offeredSizes([free, shape])).toEqual([]);
});

it('NOT-04 AK5: with a note that has agreed on a size should offer to give it up', () => {
  expect(offeredSizes([limited])).toEqual(['free_sizes']);
});

it('NOT-04 AK5: with the size given up should change only the notes that had one', () => {
  expect(freeSizes([free, limited, shape])).toEqual([
    { op: 'set', object: 'limited', props: { fontSizeLimit: null } },
  ]);
});
