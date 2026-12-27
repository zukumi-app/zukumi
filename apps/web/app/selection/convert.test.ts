import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { convertOperations, offeredConversions } from './convert';

const note = boardObject('note', {}, { id: 'a' });
const shape = boardObject('shape', {}, { id: 'b' });
const text = boardObject('text', {}, { id: 'c' });

it('OBJ-09 AK1: with notes should offer to turn them into shapes, and the other way round', () => {
  expect(offeredConversions([note])).toEqual(['convert_shape']);
  expect(offeredConversions([shape])).toEqual(['convert_note']);
  expect(offeredConversions([note, shape])).toEqual(['convert_note', 'convert_shape']);
});

it('OBJ-09 AK1: with something among them that has to stay what it is should offer nothing', () => {
  expect(offeredConversions([note, text])).toEqual([]);
  expect(offeredConversions([])).toEqual([]);
});

it('OBJ-09 AK1: with several objects should convert only those of the other kind', () => {
  expect(convertOperations([note, shape], 'convert_shape')).toEqual([
    { op: 'convert', object: 'a', kind: 'shape' },
  ]);
});
