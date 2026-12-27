import { describe, expect, it } from 'vitest';
import { intersects } from '../geometry.ts';
import { testObject } from '../test-support.ts';
import { framePlaces, freePlaceNear, nextInSeries, takenPlaces } from './placement.ts';

const note = { width: 200, height: 200 };

function noteAt(column: number, row: number) {
  return { x: column * 220, y: row * 220, ...note };
}

describe('placing', () => {
  it('NOT-05 AK2: with free room should place the next note beside', () => {
    expect(nextInSeries(noteAt(0, 0), 'right', [noteAt(0, 0)])).toEqual({ x: 220, y: 0 });
  });

  it('NOT-05 AK2: with six notes in a row should begin below the first', () => {
    const row = [0, 1, 2, 3, 4, 5].map((column) => noteAt(column, 0));

    expect(nextInSeries(noteAt(5, 0), 'right', row)).toEqual({ x: 0, y: 220 });
  });

  it('NOT-05 AK2: with a taken place should skip it in the same direction', () => {
    const taken = [noteAt(0, 0), noteAt(1, 0)];

    expect(nextInSeries(noteAt(0, 0), 'right', taken)).toEqual({ x: 440, y: 0 });
  });

  it('NOT-05 AK1: with the direction below should place the next note underneath', () => {
    const taken = [noteAt(0, 0), noteAt(0, 1)];

    expect(nextInSeries(noteAt(0, 0), 'below', taken)).toEqual({ x: 0, y: 440 });
  });

  it('NOT-05 AK2: with the edge of the frame reached should begin below the first', () => {
    const frame = { x: -20, y: -20, width: 700, height: 600 };
    const row = [0, 1, 2].map((column) => noteAt(column, 0));

    expect(nextInSeries(noteAt(2, 0), 'right', row, frame)).toEqual({ x: 0, y: 220 });
  });

  it('NOT-05 AK2: with a note on a coloured area should stay on it and begin a new row at its edge', () => {
    const area = { x: -20, y: -60, width: 480, height: 900 };
    const beside = { x: 480, y: -60, width: 480, height: 900 };

    const second = nextInSeries(noteAt(0, 0), 'right', [area, beside, noteAt(0, 0)]);
    const third = nextInSeries(noteAt(1, 0), 'right', [area, beside, noteAt(0, 0), noteAt(1, 0)]);

    expect([second, third]).toEqual([
      { x: 220, y: 0 },
      { x: 0, y: 220 },
    ]);
  });

  it('NOT-05 AK2: with a frame around the note should not count it as taken', () => {
    const objects = [
      testObject('frame', 'frame', { width: 5000, height: 5000 }),
      testObject('line', 'connector'),
      testObject('note', 'note'),
    ].map((object) => ({ object, rect: noteAt(0, 0) }));

    expect(takenPlaces(objects)).toHaveLength(1);
  });

  it('WRK-10 AK1: with new frames to place should keep clear of others with their titles', () => {
    const withTitle = { x: 0, y: -30, width: 500, height: 430 };
    const objects = [
      { object: testObject('frame', 'frame'), extent: withTitle },
      { object: testObject('line', 'connector'), extent: noteAt(5, 5) },
    ];

    expect(framePlaces(objects)).toEqual([withTitle]);
  });

  it('BRD-03 AK1: with only the note that invites to write should count nothing as taken', () => {
    const invitation = testObject('draft', 'note');

    expect(takenPlaces([{ object: invitation, rect: noteAt(0, 0) }], 'draft')).toEqual([]);
  });

  it('ZFL-10 AK5: with an empty board should place an object around the middle', () => {
    expect(freePlaceNear({ x: 500, y: 300 }, note, [])).toEqual({ x: 400, y: 200 });
  });

  it('ZFL-10 AK5: with a crowded middle should place an object nearby without covering anything', () => {
    const taken = [-1, 0, 1].flatMap((column) => [-1, 0, 1].map((row) => noteAt(column, row)));

    const place = freePlaceNear({ x: 100, y: 100 }, note, taken);

    expect(taken.some((rect) => intersects({ ...place, ...note }, rect))).toBe(false);
    expect(Math.hypot(place.x, place.y)).toBeLessThan(700);
  });

  it.each([
    ['one note in the middle', [noteAt(0, 0)], { x: -860, y: -140 }],
    ['another one on the left', [noteAt(0, 0), noteAt(-3, 0)], { x: -320, y: -500 }],
  ])(
    'ZFL-11 AK3: with something large and %s should place it right beside, not a large step away',
    (_, taken, expected) => {
      const large = { width: 840, height: 480 };

      const place = freePlaceNear({ x: 100, y: 100 }, large, taken);

      expect(taken.some((rect) => intersects({ ...place, ...large }, rect))).toBe(false);
      expect(place).toEqual(expected);
    },
  );
});
