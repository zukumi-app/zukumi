import { expect, it } from 'vitest';
import { noteTotals } from './note-totals';

const frames = [
  { id: 'a', name: 'Ideas' },
  { id: 'b', name: 'Risks' },
  { id: 'c', name: 'Empty' },
];

it('WRK-04 AK4: with notes in several frames should tell their number in each, in the order of the board', () => {
  const notes = [
    { frame: null, count: 1 },
    { frame: 'b', count: 2 },
    { frame: 'a', count: 5 },
  ];

  expect(noteTotals(notes, frames)).toEqual([
    { frame: 'Ideas', count: 5 },
    { frame: 'Risks', count: 2 },
    { frame: null, count: 1 },
  ]);
});

it('WRK-04 AK4: with a frame that is gone should count its notes among those outside', () => {
  const notes = [
    { frame: 'gone', count: 3 },
    { frame: 'a', count: 1 },
  ];

  expect(noteTotals(notes, frames)).toEqual([
    { frame: 'Ideas', count: 1 },
    { frame: null, count: 3 },
  ]);
});

it('WRK-04 AK4: with no note in a frame should leave it to the sum', () => {
  expect(noteTotals([{ frame: null, count: 4 }], frames)).toEqual([]);
});
