import type { Point } from '@zukumi/model';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { StrokeDrawing, type StrokePoint } from './drawing.ts';
import { distanceToStroke, eraseFrom, type EraserStep } from './erase.ts';
import { ribbonOf } from './ribbon.ts';

const seed = 20_261_223;
const width = 4;

function at(x: number, y = 0, pressure = 0.5): StrokePoint {
  return { x, y, pressure };
}

function draw(places: readonly StrokePoint[], zoom = 1): StrokeDrawing {
  const drawing = new StrokeDrawing(width, zoom);
  for (const place of places) drawing.add(place);
  return drawing;
}

/** A hand that never moves quite evenly. */
const anyLine = fc
  .array(
    fc.record({
      x: fc.integer({ min: -20, max: 40 }),
      y: fc.integer({ min: -30, max: 30 }),
      pressure: fc.integer({ min: 0, max: 100 }),
    }),
    { minLength: 2, maxLength: 60 },
  )
  .map((steps) => {
    let place = { x: 0, y: 0 };
    return steps.map(({ x, y, pressure }) => {
      place = { x: place.x + x, y: place.y + y };
      return { ...place, pressure: pressure / 100 };
    });
  });

describe('drawing', () => {
  it('OBJ-06 AK1: with a new place should reach the pen at once', () => {
    const { points } = draw([at(0), at(10), at(20, 5)]);

    expect(points.at(-1)).toMatchObject({ x: 20, y: 5 });
  });

  it('OBJ-06 AK1: with a trembling hand should calm the line', () => {
    const { points } = draw(
      Array.from({ length: 40 }, (_, index) => at(index * 4, (index % 2) * 2)),
    );

    const steps = points
      .slice(5, -1)
      .map(({ y }, index) => Math.abs(y - (points[index + 4]?.y ?? y)));
    expect(Math.max(...steps)).toBeLessThan(1);
  });

  it('OBJ-06 AK1: with a resting pen should not collect points', () => {
    const drawing = draw(Array.from({ length: 50 }, (_, index) => at((index % 2) * 0.1)));

    expect(drawing.finish().length).toBeLessThanOrEqual(2);
  });

  it('OBJ-06: with a straight line should keep both ends only', () => {
    const drawing = draw(Array.from({ length: 50 }, (_, index) => at(index * 3, index * 2)));

    expect(drawing.finish()).toHaveLength(2);
  });

  it('OBJ-06 AK2: with growing pressure on a straight line should keep the change', () => {
    const places = Array.from({ length: 60 }, (_, index) =>
      at(index * 5, 0, index < 30 ? 0.1 : 0.9),
    );

    const finished = draw(places).finish();

    expect(finished.length).toBeGreaterThan(2);
    expect(finished[0]?.pressure).toBeCloseTo(0.1);
    expect(finished.at(-1)?.pressure).toBeCloseTo(0.9);
  });

  it('OBJ-06: with a finer zoom should keep more detail', () => {
    const wave = Array.from({ length: 100 }, (_, index) => at(index, Math.sin(index / 5) * 3));

    expect(draw(wave, 8).finish().length).toBeGreaterThan(draw(wave, 1).finish().length);
  });

  it('OBJ-06: with any line should leave out only what lies close to the rest', () => {
    fc.assert(
      fc.property(anyLine, (places) => {
        const drawing = draw(places);
        const finished = drawing.finish();
        const middles = finished.map((point) => ({ ...point, pressure: 0 }));
        const distances = drawing.points.map((point) => distanceToStroke(middles, 0, point));
        expect(Math.max(...distances)).toBeLessThanOrEqual(0.45 + 1e-9);
      }),
      { seed, numRuns: 100 },
    );
  });

  it('OBJ-06 AK2: with pressure should widen the line', () => {
    expect(
      [...ribbonOf([at(1, 2, 0), at(3, 4, 1)], 8)].map((number) => Number(number.toFixed(3))),
    ).toEqual([1, 2, 1.4, 3, 4, 5.8]);
  });
});

describe('erasing', () => {
  const line = [at(0), at(100)];

  function step(from: Point, to: Point = from, radius = 5): EraserStep {
    return { from, to, radius };
  }

  it('OBJ-06 AK4: with an eraser across the middle should leave both ends', () => {
    const pieces = eraseFrom(line, width, step({ x: 50, y: -20 }, { x: 50, y: 20 }));

    // Half of the line is 1.8 wide here, so 6.8 disappear on both sides.
    expect(pieces?.map((piece) => piece.map(({ x }) => Number(x.toFixed(6))))).toEqual([
      [0, 43.2],
      [56.8, 100],
    ]);
  });

  it('OBJ-06 AK4: with an eraser beside the line should return null', () => {
    expect(eraseFrom(line, width, step({ x: 50, y: 10 }))).toBeNull();
  });

  it('OBJ-06 AK4: with a fast eraser should not jump over the line', () => {
    const pieces = eraseFrom(line, width, step({ x: 50, y: -900 }, { x: 50, y: 900 }));

    expect(pieces).toHaveLength(2);
  });

  it('OBJ-06 AK4: with an eraser along the whole line should leave nothing', () => {
    expect(eraseFrom(line, width, step({ x: -10, y: 0 }, { x: 110, y: 0 }))).toEqual([]);
  });

  it('OBJ-06 AK4: with a tiny rest should remove it as well', () => {
    const pieces = eraseFrom(line, width, step({ x: 9, y: 0 }));

    expect(pieces?.map((piece) => piece[0]?.x.toFixed(1))).toEqual(['15.8']);
  });

  it('OBJ-06 AK4: with a dot under the eraser should remove it', () => {
    expect(eraseFrom([at(3, 3)], width, step({ x: 0, y: 0 }))).toEqual([]);
  });

  it('OBJ-06 AK4: with a line crossed twice should keep every point beside the eraser', () => {
    const zigzag = [at(0), at(40), at(80), at(80, 40), at(40, 40), at(0, 40)];

    const pieces = eraseFrom(zigzag, width, step({ x: 60, y: -20 }, { x: 60, y: 60 })) ?? [];

    const corners = pieces.map((piece) => piece.map(({ x, y }) => [Math.round(x), y]));
    expect(corners).toEqual([
      [
        [0, 0],
        [40, 0],
        [53, 0],
      ],
      [
        [67, 0],
        [80, 0],
        [80, 40],
        [67, 40],
      ],
      [
        [53, 40],
        [40, 40],
        [0, 40],
      ],
    ]);
  });

  it('OBJ-06 AK4: with any line should leave parts of it that the eraser has not reached', () => {
    const place = fc.record({
      x: fc.integer({ min: 0, max: 200 }),
      y: fc.integer({ min: -60, max: 60 }),
    });
    fc.assert(
      fc.property(anyLine, place, place, (points, from, to) => {
        const eraser = [at(from.x, from.y), at(to.x, to.y)];
        const rest = (eraseFrom(points, width, step(from, to)) ?? [points]).flat();
        const toEraser = rest.map((point) => distanceToStroke(eraser, 0, point));
        const toLine = rest.map((point) => distanceToStroke(points, 0, point));
        expect(Math.min(...toEraser)).toBeGreaterThan(5);
        expect(Math.max(...toLine)).toBeLessThan(1e-6);
      }),
      { seed, numRuns: 200 },
    );
  });
});

describe('hits', () => {
  it('ZFL-04: with a place on the line should be inside', () => {
    expect(distanceToStroke([at(0), at(100)], width, { x: 40, y: 1 })).toBeCloseTo(-0.8);
  });

  it('ZFL-04: with a place beside the line should return the distance to its edge', () => {
    expect(distanceToStroke([at(0), at(100)], width, { x: 40, y: 11.8 })).toBeCloseTo(10);
  });
});
