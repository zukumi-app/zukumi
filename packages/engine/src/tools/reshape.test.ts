import { shapeSize, type TurnedRect } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { cornerHeightsOf, cornerLimitsOf, reshapingOf } from '../kinds/reshaping.ts';
import { testObject } from '../test-support.ts';
import { select } from './select.ts';
import { createBoard, TestPointer } from './test-support.ts';
import type { Grip, Snapping, ToolContext } from './tool.ts';

const upright = { rotation: 0, turnsAround: 'center' } as const;
const noteBox: TurnedRect = { x: 100, y: 100, width: 200, height: 200, ...upright };
const shapeBox: TurnedRect = { x: 100, y: 100, ...shapeSize, ...upright };

/** A person whose pointer always finds the same grip of the only object. */
function gripping(
  kind: 'note' | 'shape' | 'frame',
  grip: Grip,
  box: TurnedRect,
  { zoom = 1, ...others }: Partial<ToolContext> = {},
): TestPointer {
  const object = testObject('a', kind);
  const reshaping = {
    ...{ box, ...reshapingOf(object) },
    ...{ cornerLimits: cornerLimitsOf(object, box), cornerHeights: cornerHeightsOf(object, box) },
  };
  const board = createBoard({
    selection: ['a'],
    context: {
      ...others,
      zoom,
      gripAt: () => ({ object: 'a', grip }),
      reshapingOf: () => reshaping,
    },
  });
  return new TestPointer(board, select);
}

const corner = { x: 300, y: 300 };

it('NOT-03 AK1: with a corner dragged sideways should stay proportional', () => {
  const pointer = gripping('note', 'bottom-right', noteBox);

  pointer.down(corner).move({ x: 500, y: 300 });

  expect(pointer.last('reshape')?.box).toEqual({ ...noteBox, width: 300, height: 300 });
});

it.each([
  { name: 'Shift', keys: { shift: true, adds: true } },
  { name: 'Ctrl or Cmd', keys: { exact: true, adds: true } },
  { name: 'Alt', keys: { alt: true } },
  { name: 'every key', keys: { shift: true, exact: true, alt: true, adds: true } },
])('NOT-03 AK1: with $name held should stay proportional all the same', ({ keys }) => {
  const pointer = gripping('note', 'bottom-right', noteBox);

  pointer.down(corner, keys).move({ x: 500, y: 300 }, keys);

  expect(pointer.last('reshape')?.box).toEqual({ ...noteBox, width: 300, height: 300 });
});

it.each([
  { size: 'S', at: 243, height: 140 },
  { size: 'M', at: 297, height: 200 },
  { size: 'L', at: 383, height: 280 },
])('NOT-03 AK2: with a height close to $size should snap to $height', ({ at, height }) => {
  const pointer = gripping('note', 'bottom-right', noteBox);

  pointer.down(corner).move({ x: 500, y: 500 }).move({ x: at, y: at });

  expect(pointer.last('reshape')?.box.height).toBeCloseTo(height, 9);
});

it.each([
  { name: 'far outwards', to: { x: 5000, y: 5000 }, height: 800 },
  { name: 'past the opposite corner', to: { x: -900, y: -900 }, height: 60 },
])('NOT-03 AK2: with a drag $name should stop at a height of $height', ({ to, height }) => {
  const pointer = gripping('note', 'bottom-right', noteBox);

  pointer.down(corner).move(to);

  expect(pointer.last('reshape')?.box.height).toBeCloseTo(height, 9);
});

it.each([
  { handle: 'right', from: 300, to: 360, left: 100, width: 200 },
  { handle: 'right', from: 300, to: 380, left: 100, width: 340 },
  { handle: 'right', from: 300, to: 900, left: 100, width: 340 },
  { handle: 'right', from: 300, to: -500, left: 100, width: 200 },
  { handle: 'left', from: 100, to: 40, left: 100, width: 200 },
  { handle: 'left', from: 100, to: 20, left: -40, width: 340 },
] as const)(
  'NOT-03 AK4: with the $handle side dragged from $from to $to should be $width wide and keep the other side',
  ({ handle, from, to, left, width }) => {
    const pointer = gripping('note', handle, noteBox);

    pointer.down({ x: from, y: 200 }).move({ x: to, y: 230 });

    expect(pointer.last('reshape')?.box).toEqual({ ...noteBox, x: left, width });
  },
);

it('NOT-03 AK4: with a turned note should keep the middle of the other side in place', () => {
  const turned = { ...noteBox, rotation: 90 };
  const pointer = gripping('note', 'right', turned);

  pointer.down({ x: 200, y: 300 }).move({ x: 200, y: 400 });

  // Its right side points down, so the note reaches from 100 to 440 there.
  const { x, y, width, height } = pointer.last('reshape')?.box ?? turned;
  expect([width, height]).toEqual([340, 200]);
  expect([x + width / 2, y + height / 2].map(Math.round)).toEqual([200, 270]);
});

it('NOT-03 AK4: with every key held should only know the two formats all the same', () => {
  const keys = { shift: true, exact: true, alt: true, adds: true };
  const pointer = gripping('note', 'right', noteBox);

  pointer.down({ x: 300, y: 200 }, keys).move({ x: 380, y: 200 }, keys);

  expect(pointer.last('reshape')?.box).toEqual({ ...noteBox, width: 340 });
});

it('with a corner grabbed next to its point should not change the size at once', () => {
  const pointer = gripping('note', 'bottom-right', noteBox);

  pointer.down({ x: 306, y: 304 }).up({ x: 306, y: 304 });

  expect(pointer.last('reshape')?.box).toEqual(noteBox);
});

it('with the top left corner should keep the bottom right one in place', () => {
  const pointer = gripping('note', 'top-left', noteBox);

  pointer.down({ x: 100, y: 100 }).move({ x: -100, y: -100 });

  expect(pointer.last('reshape')?.box).toEqual({
    ...noteBox,
    x: -100,
    y: -100,
    width: 400,
    height: 400,
  });
});

it.each([
  { handle: 'right', to: { x: 400, y: 900 }, size: { width: 300, height: 160 } },
  { handle: 'bottom', to: { x: 900, y: 300 }, size: { width: 240, height: 200 } },
  { handle: 'bottom-right', to: { x: 400, y: 300 }, size: { width: 300, height: 200 } },
] as const)('ZFL-06 AK1: with the handle $handle should reach the pointer', (change) => {
  const { handle, to, size } = change;
  const from = { right: { x: 340, y: 180 }, bottom: { x: 220, y: 260 } };
  const pointer = gripping('shape', handle, shapeBox);

  pointer.down(handle === 'bottom-right' ? { x: 340, y: 260 } : from[handle]).move(to);

  expect(pointer.last('reshape')?.box).toEqual({ ...shapeBox, ...size });
});

it('ZFL-06 AK1: with Shift should keep the proportions', () => {
  const pointer = gripping('shape', 'bottom-right', shapeBox);

  pointer.down({ x: 340, y: 260 }).move({ x: 580, y: 420 }, { shift: true });

  const { width = 0, height = 0 } = pointer.last('reshape')?.box ?? {};
  expect([width, height]).toEqual([480, 320]);
});

it('ZFL-06 AK1: with the corner of a frame dragged should follow it, with Shift keep the proportions', () => {
  const frame: TurnedRect = { x: 0, y: 0, width: 480, height: 300, ...upright };
  const [free, kept] = [{}, { shift: true }].map((keys) =>
    gripping('frame', 'bottom-right', frame)
      .down({ x: 480, y: 300 })
      .move({ x: 360, y: 600 }, keys)
      .last('reshape'),
  );

  expect(free?.box).toMatchObject({ width: 360, height: 600 });
  const { width = 0, height = 1 } = kept?.box ?? {};
  expect(width / height).toBeCloseTo(480 / 300, 9);
  expect(width).not.toBe(480);
});

it('with a side dragged past the other should stop before nothing is left', () => {
  const pointer = gripping('shape', 'right', shapeBox);

  pointer.down({ x: 340, y: 180 }).move({ x: -500, y: 160 });

  expect(pointer.last('reshape')?.box).toEqual({ ...shapeBox, width: 4 });
});

it('ZFL-06 AK1: with a turned shape should resize along its own sides', () => {
  const turned = { ...shapeBox, rotation: 90 };
  const pointer = gripping('shape', 'right', turned);

  // Turned clockwise, the right side lies at the bottom.
  pointer.down({ x: 220, y: 300 }).move({ x: 220, y: 400 });

  const { width = 0, height = 0 } = pointer.last('reshape')?.box ?? {};
  expect(width).toBeCloseTo(340, 9);
  expect(height).toBeCloseTo(160, 9);
});

it('with Escape should take it back', () => {
  const pointer = gripping('shape', 'right', shapeBox);

  pointer.down({ x: 340, y: 180 }).move({ x: 400, y: 160 }).escape();

  expect(pointer.kinds.at(-1)).toBe('cancel_reshape');
});

describe('turning', () => {
  /** On the right of the middle, so that the angle of the pointer is that of the turn. */
  const start = { x: 420, y: 180 };
  const at = (degrees: number) => {
    const angle = (degrees * Math.PI) / 180;
    return { x: 220 + 200 * Math.cos(angle), y: 180 + 200 * Math.sin(angle) };
  };

  it.each([
    { degrees: 20, shift: false, rotation: 20 },
    { degrees: 43, shift: false, rotation: 45 },
    { degrees: 88, shift: false, rotation: 90 },
    { degrees: 20, shift: true, rotation: 15 },
    { degrees: -30, shift: false, rotation: 330 },
  ])(
    'ZFL-06: with the pointer turned by $degrees and Shift $shift should turn to $rotation',
    ({ degrees, shift, rotation }) => {
      const pointer = gripping('shape', 'turn', shapeBox);

      pointer.down(start).move(at(degrees), { shift });

      const box = pointer.last('reshape')?.box;
      expect(box?.rotation).toBeCloseTo(rotation, 9);
      expect({ ...box, rotation: 0 }).toEqual(shapeBox);
    },
  );

  it('ZFL-06: with an object already turned should go on from its angle', () => {
    const pointer = gripping('shape', 'turn', { ...shapeBox, rotation: 100 });

    pointer.down(start).move(at(20));

    expect(pointer.last('reshape')?.box.rotation).toBeCloseTo(120, 9);
  });

  it('with the pointer let go should save once', () => {
    const pointer = gripping('shape', 'turn', shapeBox);

    pointer.down(start).move(at(20)).up(at(20));

    expect(pointer.runner.name).toBe('none');
    expect(pointer.kinds.slice(-2)).toEqual(['reshape', 'finish_reshape']);
  });
});

describe('lining up a dragged edge', () => {
  const calls: Parameters<Snapping['resize']>[] = [];
  const guides = [{ type: 'line', axis: 'x', at: 400, from: 0, to: 9 }] as const;
  const noSnap = () => ({ by: { x: 0, y: 0 }, guides: [] });
  const snapping: Snapping = {
    move: noSnap,
    place: noSnap,
    corner: (point) => point,
    resize(...call) {
      calls.push(call);
      return { by: { x: 4, y: 0 }, guides };
    },
  };
  const right = { x: shapeBox.x + shapeBox.width, y: shapeBox.y + shapeBox.height / 2 };
  const nearby = { x: right.x + 30, y: right.y };

  it('OBJ-14 AK9: with a side close to that of a neighbour should end there', () => {
    const pointer = gripping('shape', 'right', shapeBox, { snapping });

    pointer.down(right).move(nearby);

    expect(pointer.last('reshape')).toMatchObject({
      box: { ...shapeBox, width: shapeBox.width + 34 },
      guides,
    });
    // Only the side that is being dragged may move.
    expect(calls.at(-1)?.[1]).toEqual({ x: 1, y: 0 });
  });

  it('ZFL-07 AK2: with Ctrl held should end at the pointer', () => {
    const pointer = gripping('shape', 'right', shapeBox, { snapping });

    pointer.down(right).move(nearby, { exact: true });

    expect(pointer.last('reshape')).toMatchObject({
      box: { ...shapeBox, width: shapeBox.width + 30 },
      guides: [],
    });
  });

  it('with a turned object should not line up', () => {
    const turned = { ...shapeBox, rotation: 30 };
    const pointer = gripping('shape', 'right', turned, { snapping });

    pointer.down(right).move(nearby);

    expect(pointer.last('reshape')?.guides).toEqual([]);
  });
});

describe('scaling several objects', () => {
  const rect = { x: 100, y: 100, width: 400, height: 200 };
  const outerCorner = { x: 500, y: 300 };

  function scaling(least = 0.5, most = 4): TestPointer {
    const context = {
      gripAt: () => ({ object: null, grip: 'bottom-right' as const }),
      scalable: { rect, least, most },
    };
    return new TestPointer(createBoard({ selection: ['a', 'b'], context }), select);
  }

  it('ZFL-06 AK2: with a corner dragged should scale all of them in proportion', () => {
    const pointer = scaling();

    // Along the diagonal, which runs twice as far to the right as down.
    pointer.down(outerCorner).move({ x: 700, y: 400 }).up({ x: 900, y: 500 });

    expect(pointer.effects.slice(-2)).toMatchObject([
      { type: 'scale', from: rect, to: { x: 100, y: 100, width: 800, height: 400 } },
      { type: 'finish_reshape' },
    ]);
  });

  it('NOT-03 AK2: with one of them at its limit should stop for all', () => {
    const pointer = scaling(0.5, 1.5);

    pointer.down(outerCorner).move({ x: 5000, y: 5000 });

    expect(pointer.last('scale')?.to).toMatchObject({ width: 600, height: 300 });
  });

  it('with Escape should take it back', () => {
    const pointer = scaling();

    pointer.down(outerCorner).move({ x: 900, y: 320 }).escape();

    expect(pointer.effects.at(-1)).toEqual({ type: 'cancel_reshape' });
  });
});
