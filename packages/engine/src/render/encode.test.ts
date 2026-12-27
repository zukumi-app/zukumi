import { shapePath, shapeVariants, type Rect } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { DrawGroup, DrawItem, Matrix } from '../kinds/draw-item.ts';
import { curlOf } from '../kinds/curl.ts';
import { encodeGroup } from './encode.ts';
import { form, INSTANCE_BYTES, InstanceList } from './instances.ts';
import { createPalette } from './palette.ts';

const UPRIGHT: Matrix = [1, 0, 0, 1, 50, 20];
/** A quarter turn clockwise. */
const QUARTER: Matrix = [0, 1, -1, 0, 50, 20];
const sheet: DrawItem = { type: 'paper', width: 200, height: 100, scale: 1, color: 'note-mint' };

function pathOf(
  variant: (typeof shapeVariants)[number],
  fill: 'note-mint' | null = 'note-mint',
): DrawItem {
  return {
    type: 'path',
    path: shapePath(variant, 180, 120),
    fill,
    stroke: { color: 'ink', width: 2, style: 'solid' },
  };
}

function encode(
  items: readonly DrawItem[],
  { matrix = UPRIGHT, tolerance = 0.25, origin = { x: 0, y: 0 } } = {},
) {
  const list = new InstanceList();
  const bounds: Rect = { x: 0, y: 0, width: 180, height: 120 };
  const group: DrawGroup = { object: 'a', matrix, bounds, opacity: 1, items };
  const hasPieces = encodeGroup(group, list, {
    palette: createPalette('light'),
    origin,
    tilesOf: () => [],
    tolerance,
  });
  const numbers = new Float32Array(list.bytes.slice().buffer);
  const size = INSTANCE_BYTES / 4;
  const instances = Array.from({ length: list.count }, (_, index) => {
    const [x, y, width, height, kind, first, second, third] = numbers.slice(index * size);
    return {
      form: kind,
      rect: { x, y, width, height },
      values: [first, second, third],
      texture: Array.from(numbers.slice(index * size + 8, index * size + 12)),
      turn: numbers[index * size + 14],
    };
  });
  const opacities = instances.map((_, index) => numbers[index * size + 13]);
  return { hasPieces, instances, opacities };
}

it('WRK-09 AK3: with a pale path should show it as pale as it is, and its neighbours fully', () => {
  const pale = { ...pathOf('rectangle'), opacity: 0.45 } as DrawItem;

  const { opacities } = encode([pale, sheet]);

  expect(opacities).toEqual([Math.fround(0.45), 1]);
});

describe('ribbons', () => {
  const points = Float32Array.from([0, 0, 2, 50, 0, 2, 52, 10, 2, 52, 50, 4]);

  it('OBJ-06 AK2: with changing width should hand over half of it at both ends', () => {
    const { instances } = encode([{ type: 'ribbon', points, color: 'ink', isMarker: false }]);

    expect(instances.map(({ form: kind }) => kind)).toEqual(Array(3).fill(form.ribbon));
    expect(instances.at(-1)?.values).toEqual([2, 4, 0]);
  });

  it('OBJ-06: with a small picture should leave out pieces nobody can see', () => {
    const { instances } = encode([{ type: 'ribbon', points, color: 'ink', isMarker: false }], {
      tolerance: 2,
    });

    expect(instances).toHaveLength(2);
  });

  it('OBJ-06: with many points on a straight way should need a single piece', () => {
    const straight = Float32Array.from(
      Array.from({ length: 20 }, (_, index) => [index * 5, index * 2, 3]).flat(),
    );

    const { instances } = encode([
      { type: 'ribbon', points: straight, color: 'ink', isMarker: false },
    ]);

    expect(instances).toHaveLength(1);
  });

  it('OBJ-06 AK2: with changing width on a straight way should keep the change', () => {
    const swelling = Float32Array.from([0, 0, 2, 50, 0, 6, 100, 0, 2]);

    const { instances } = encode([
      { type: 'ribbon', points: swelling, color: 'ink', isMarker: false },
    ]);

    expect(instances.map(({ values }) => values)).toEqual([
      [2, 6, 0],
      [6, 2, 0],
    ]);
  });

  it('OBJ-06: with a gentle bend should let its pieces meet, and round off a sharp one', () => {
    const jointsOf = (...bend: number[]) => {
      const line = Float32Array.from([0, 0, 2, 50, 0, 2, ...bend]);
      const ribbon = { type: 'ribbon', points: line, color: 'ink', isMarker: false } as const;
      return encode([ribbon]).instances.map(({ texture }) => texture);
    };

    const [gentle, sharp] = [jointsOf(100, 10, 2), jointsOf(0, 10, 2)];

    const [direction, across] = gentle[0]?.slice(2) ?? [];
    expect(direction).toBeCloseTo(0.995, 2);
    expect(across).toBeCloseTo(0.0985, 2);
    expect(gentle[1]?.slice(0, 2)).toEqual([direction, across]);
    expect(sharp).toEqual([
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ]);
  });

  it('OBJ-06 AK3: with a marker should round off every joint, because nothing looks marked twice', () => {
    const line = Float32Array.from([0, 0, 12, 50, 0, 12, 100, 10, 12]);

    const { instances } = encode([{ type: 'ribbon', points: line, color: 'ink', isMarker: true }]);

    expect(instances.map(({ texture }) => texture)).toEqual(Array(2).fill([0, 0, 0, 0]));
  });

  it('OBJ-06: with a tight bend of a wide pen should round it off, or its edge would have gaps', () => {
    const bend = (length: number) => {
      const line = Float32Array.from([0, 0, 8, length, 0, 8, 1.7 * length, 0.7 * length, 8]);
      const ribbon = { type: 'ribbon', points: line, color: 'ink', isMarker: false } as const;
      return encode([ribbon], { tolerance: 0.01 }).instances[0]?.texture.slice(2);
    };

    const [wide, tight] = [bend(50), bend(2)];

    expect(wide).not.toEqual([0, 0]);
    expect(tight).toEqual([0, 0]);
  });

  it('OBJ-06: with a single dot should still draw it', () => {
    const dot = Float32Array.from([10, 10, 3]);

    const { instances } = encode([{ type: 'ribbon', points: dot, color: 'ink', isMarker: false }]);

    expect(instances).toEqual([
      {
        form: form.ribbon,
        rect: { x: 60, y: 30, width: 60, height: 30 },
        values: [3, 3, 0],
        texture: [0, 0, 0, 0],
        turn: 0,
      },
    ]);
  });
});

describe('drawings as rectangles', () => {
  it.each([
    { variant: 'rectangle', kind: form.rectangle, radius: 0 },
    { variant: 'rounded_rectangle', kind: form.rectangle, radius: 20 },
    { variant: 'ellipse', kind: form.ellipse, radius: 0 },
    { variant: 'diamond', kind: form.diamond, radius: 0 },
  ] as const)('OBJ-03: with a $variant should need a single one', ({ variant, kind, radius }) => {
    const { instances } = encode([pathOf(variant)]);

    expect(instances).toEqual([
      {
        form: kind,
        rect: { x: 50, y: 20, width: 180, height: 120 },
        values: [2, 0, radius],
        texture: [0, 0, 0, 0],
        turn: 0,
      },
    ]);
  });

  /** One line of 30 by 16 units. */
  function textItem(place: object = {}): DrawItem {
    const line = {
      ...{ paragraph: 0, start: 0, end: 5, next: 5, hyphen: false, inset: 0, width: 30 },
      ...{ direction: 'ltr' as const, pictures: [] },
    };
    const layout = { fontSize: 12, lineHeight: 16, offsetTop: 0, width: 30, overflows: false };
    const text = { paragraphs: ['Hallo'], boxWidth: 30, layout: { ...layout, lines: [line] } };
    return {
      type: 'text',
      text,
      color: 'ink',
      x: 0,
      y: 0,
      scale: 1,
      ...place,
    } as unknown as DrawItem;
  }

  it('OBJ-04 AK21: with a text at an angle should turn it around its corner', () => {
    const { instances } = encode([textItem({ x: 10, y: 40, turn: -Math.PI / 2 })]);

    const [{ rect, turn } = { rect: {}, turn: 0 }] = instances;
    const { x = 0, y = 0, width = 0, height = 0 } = rect as Partial<Rect>;
    expect(turn).toBeCloseTo(-Math.PI / 2, 6);
    // From the corner at 60, 60 the line leads up.
    expect(y + height / 2).toBeCloseTo(60 - width / 2);
    expect(x + width / 2).toBeGreaterThan(60);
    expect(x + width / 2).toBeLessThan(76);
  });

  it('NOT-07: with a text that is an extra should leave out the bar for small sizes', () => {
    const item = textItem();

    const counts = [item, { ...item, isExtra: true } as DrawItem].map(
      (one) => encode([one]).instances.length,
    );

    expect(counts).toEqual([1, 0]);
  });

  it('NOT-14 AK2: with a note should always hand over how its corners bend', () => {
    const { instances } = encode([sheet]);

    const { left, right } = curlOf('a');
    const [scale, ...corners] = instances[0]?.values ?? [];
    expect(scale).toBe(1);
    expect(corners).toEqual([expect.closeTo(left, 6), expect.closeTo(right, 6)]);
  });

  it.each(['parallelogram', 'trapezoid', 'star', 'process', 'cylinder'] as const)(
    'OBJ-03: with a %s should cut it into triangles and edges',
    (variant) => {
      const { instances } = encode([pathOf(variant)]);

      const forms = new Set(instances.map(({ form: kind }) => kind));
      expect(forms.has(form.triangle) && forms.has(form.rim)).toBe(true);
      expect(forms.has(form.rectangle)).toBe(false);
    },
  );

  it('OBJ-03 AK1: with dots around round corners should cut the outline into pieces', () => {
    const dotted = {
      ...pathOf('rounded_rectangle'),
      stroke: { color: 'ink', width: 2, style: 'dotted' },
    };

    const { instances } = encode([dotted as DrawItem]);

    expect(instances.map(({ form: kind }) => kind)).not.toContain(form.rectangle);
  });

  it('OBJ-03: with every variant should be able to draw it, filled or not', () => {
    const counts = shapeVariants.flatMap((variant) =>
      ([null, 'note-mint'] as const).map(
        (fill) => encode([pathOf(variant, fill)]).instances.length,
      ),
    );

    expect(Math.min(...counts)).toBeGreaterThan(0);
  });

  it('with a finer tolerance should cut curves into more pieces, but not straight lines', () => {
    const [cylinder, star] = (['cylinder', 'star'] as const).map((variant) =>
      [2, 0.1].map((tolerance) => encode([pathOf(variant)], { tolerance })),
    );

    expect(cylinder?.[1]?.instances.length).toBeGreaterThan(cylinder?.[0]?.instances.length ?? 0);
    expect(star?.[1]?.instances).toEqual(star?.[0]?.instances);
    expect([cylinder?.[0]?.hasPieces, star?.[0]?.hasPieces]).toEqual([true, false]);
  });

  it('ZFL-06: with a turned object should turn a sheet around its middle and keep its size', () => {
    const { instances } = encode([sheet], { matrix: QUARTER });

    const [{ rect, turn } = { rect: null, turn: 0 }] = instances;
    // The middle lies at 100, 50 before turning, so at -50, 100 after it.
    expect(rect).toEqual({ x: -100, y: 70, width: 200, height: 100 });
    expect(turn).toBeCloseTo(Math.PI / 2, 6);
  });

  it('ZFL-06: with a turned object should turn the corners of its pieces', () => {
    const triangle = {
      ...pathOf('triangle', null),
      path: [
        ['M', 0, 0],
        ['L', 10, 0],
      ],
    } as DrawItem;

    const { instances } = encode([triangle], { matrix: QUARTER });

    const { x, y, width, height } = instances[0]?.rect ?? {};
    expect([x, y, width, height]).toEqual([50, 20, 50, 30]);
  });

  it('with an object far out should give all corners relative to the origin', () => {
    const far = 5_000_000;
    const { instances } = encode([pathOf('star')], {
      matrix: [1, 0, 0, 1, far, far],
      origin: { x: far, y: far },
    });

    const numbers = instances.flatMap(({ rect }) => Object.values(rect));
    expect(Math.max(...numbers.map((value) => Math.abs(value ?? Infinity)))).toBeLessThan(200);
  });
});
