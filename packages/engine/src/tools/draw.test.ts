import { decodeStroke, kinds } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { ObjectTemplate } from '../contract.ts';
import { drawStroke } from './draw.ts';
import { createBoard, TestPointer } from './test-support.ts';

const template: ObjectTemplate<'stroke'> = {
  kind: 'stroke',
  props: { ...kinds.stroke.defaults(), color: 'petrol', width: 4 },
};

function drawnBy(pointer: TestPointer) {
  const created = pointer.last('create');
  if (created?.template.kind !== 'stroke') throw new Error('No line was drawn');
  const { corner } = created;
  const { props } = created.template;
  const points = decodeStroke(props.points).map(({ x, y, pressure }) => ({
    x: x + corner.x,
    y: y + corner.y,
    pressure,
  }));
  return { props, corner, points };
}

describe('the pen', () => {
  it('OBJ-06 AK1: with the pen moving should show the line up to the pen', () => {
    const pointer = new TestPointer(createBoard(), drawStroke(template));

    pointer.down({ x: 50, y: 50 }).move({ x: 90, y: 50 }).move({ x: 90, y: 20 });

    expect(pointer.last('draw')?.corner).toEqual({ x: 50, y: 20 });
    expect(pointer.last('create')).toBeUndefined();
  });

  it('OBJ-06 AK1: with the pen lifted should leave a line from the first to the last place', () => {
    const pointer = new TestPointer(createBoard(), drawStroke(template));

    pointer.down({ x: 50, y: 50 }).move({ x: 90, y: 50 }).up({ x: 90, y: 20 });

    const { points, props } = drawnBy(pointer);
    expect(points[0]).toMatchObject({ x: 50, y: 50 });
    expect(points.at(-1)).toMatchObject({ x: 90, y: 20 });
    expect(props).toMatchObject({ color: 'petrol', width: 4 });
  });

  it('OBJ-06 AK2: with more pressure should keep it at that place', () => {
    const pointer = new TestPointer(createBoard(), drawStroke(template), { device: 'pen' });
    const at = { x: 200, y: 50 };

    pointer
      .down({ x: 50, y: 50 }, { trail: [{ at: { x: 50, y: 50 }, pressure: 0.1 }] })
      .up(at, { trail: [{ at, pressure: 1 }] });

    const [first, last] = drawnBy(pointer).points;
    expect(last?.pressure).toBeGreaterThan(first?.pressure ?? 1);
  });

  it('OBJ-06 AK1: with several places in one report should use all of them', () => {
    const pointer = new TestPointer(createBoard(), drawStroke(template));
    const places = [
      { x: 100, y: 150 },
      { x: 150, y: 50 },
    ];
    pointer.down({ x: 50, y: 50 });

    pointer.up({ x: 150, y: 50 }, { trail: places.map((at) => ({ at, pressure: 0.5 })) });

    expect(drawnBy(pointer).points.length).toBeGreaterThan(2);
  });

  it('OBJ-06: with a tap should leave a dot', () => {
    const pointer = new TestPointer(createBoard(), drawStroke(template)).click({ x: 50, y: 50 });

    expect(drawnBy(pointer).corner).toEqual({ x: 50, y: 50 });
  });

  it('OBJ-06: with Shift should draw a straight line', () => {
    const pointer = new TestPointer(createBoard(), drawStroke(template), { shift: true });

    pointer.down({ x: 0, y: 0 }).move({ x: 50, y: 90 }).up({ x: 100, y: 0 });

    expect(drawnBy(pointer).points).toHaveLength(2);
  });

  it.each(['pen', 'marker'] as const)(
    'OBJ-06 AK5: with Shift should keep a line of the %s in steps of 45 degrees',
    (tool) => {
      const { props } = template;
      const line = { ...template, props: { ...props, tool } };
      const pointer = new TestPointer(createBoard(), drawStroke(line), { shift: true });

      pointer.down({ x: 0, y: 0 }).move({ x: 60, y: 90 }).up({ x: 100, y: 80 });

      expect(drawnBy(pointer).points).toMatchObject([
        { x: 0, y: 0 },
        { x: 90, y: 90 },
      ]);
    },
  );

  it('OBJ-06 AK5: with Shift on the way should already show the line in its step', () => {
    const pointer = new TestPointer(createBoard(), drawStroke(template), { shift: true });

    pointer.down({ x: 50, y: 50 }).move({ x: 150, y: 40 });

    // The upper edge would be at 40 if the line followed the pointer.
    expect(pointer.last('draw')?.corner).toEqual({ x: 50, y: 50 });
  });

  it('OBJ-06: with a very long line should save it in parts', () => {
    const pointer = new TestPointer(createBoard(), drawStroke(template));
    pointer.down({ x: 0, y: 0 });
    const trail = Array.from({ length: 2_100 }, (_, index) => ({
      at: { x: index, y: (index % 2) * 40 },
      pressure: 0.5,
    }));

    pointer.move({ x: 2_100, y: 0 }, { trail }).up({ x: 2_110, y: 0 });

    expect(pointer.kinds.filter((kind) => kind === 'create')).toHaveLength(2);
  });

  it('OBJ-06: with Escape should leave nothing', () => {
    const pointer = new TestPointer(createBoard(), drawStroke(template));

    pointer.down({ x: 50, y: 50 }).move({ x: 90, y: 50 }).escape();

    expect(pointer.kinds.at(-1)).toBe('withdraw');
    expect(pointer.last('create')).toBeUndefined();
  });

  it('OBJ-06: with a pen in use should move the view with a finger', () => {
    const board = createBoard({ context: { penInUse: true } });
    const pointer = new TestPointer(board, drawStroke(template), { device: 'touch' });

    pointer.down({ x: 50, y: 50 }).move({ x: 90, y: 50 });

    expect(pointer.kinds).toContain('pan');
    expect(pointer.last('draw')).toBeUndefined();
  });
});
