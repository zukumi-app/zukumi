import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { similarTo } from './similar';

const board = [
  boardObject('note', { color: 'mint' }, { id: 'a' }),
  boardObject('note', { color: 'mint', scale: 2 }, { id: 'b' }),
  boardObject('note', { color: 'sky' }, { id: 'c' }),
  boardObject('shape', { fill: 'mint' }, { id: 'd' }),
];

it('ZFL-04 AK5: with a note should find the notes of the same colour, whatever their size', () => {
  expect(similarTo(board.slice(0, 1), board)).toEqual(['a', 'b']);
});

it('ZFL-04 AK5: with texts and lines, which have no filling, should compare their own colour', () => {
  const plain = [
    boardObject('text', { color: 'brick' }, { id: 'brick' }),
    boardObject('text', { color: 'ink' }, { id: 'ink' }),
    boardObject('stroke', { color: 'brick' }, { id: 'line' }),
    boardObject('stroke', { color: 'ink' }, { id: 'other line' }),
  ];

  expect(similarTo(plain.slice(0, 1), plain)).toEqual(['brick']);
  expect(similarTo(plain.slice(2, 3), plain)).toEqual(['line']);
});

it('ZFL-04 AK5: with a marker should find only markers of the same colour', () => {
  const lines = [
    boardObject('stroke', { tool: 'marker', color: 'green' }, { id: 'green' }),
    boardObject('stroke', { tool: 'marker', color: 'yellow' }, { id: 'yellow' }),
  ];

  expect(similarTo(lines.slice(0, 1), lines)).toEqual(['green']);
});

it('ZFL-04 AK5: with several kinds should find what resembles any of them', () => {
  expect(similarTo([...board.slice(2, 3), ...board.slice(3)], board)).toEqual(['c', 'd']);
});

it('ZFL-04 AK5: with a picture, which has no colour, should find all pictures', () => {
  const pictures = ['one', 'two'].map((id) => boardObject('image', {}, { id }));

  expect(similarTo(pictures.slice(0, 1), [...board, ...pictures])).toEqual(['one', 'two']);
});
