import { kinds, type Point } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { ObjectTemplate } from '../contract.ts';
import type { Guide, Snap } from '../snapping/snap.ts';
import { carryNew, place } from './place.ts';
import { createBoard, TestPointer } from './test-support.ts';
import type { ToolContext } from './tool.ts';

const note: ObjectTemplate = {
  kind: 'note',
  props: { format: 'normal', scale: 1, color: 'straw' },
};
const text: ObjectTemplate = {
  kind: 'text',
  props: { width: 96, sizing: 'auto', fontSize: 24, color: 'ink' },
};
const shape: ObjectTemplate<'shape'> = {
  kind: 'shape',
  props: {
    variant: 'rectangle',
    width: 180,
    height: 120,
    fill: 'white',
    stroke: 'ink',
    strokeWidth: 2,
    strokeStyle: 'solid',
    opacity: 1,
    align: 'center',
  },
};
const connector: ObjectTemplate = { kind: 'connector', props: kinds.connector.defaults() };
const frame: ObjectTemplate = { kind: 'frame', props: kinds.frame.defaults() };
const at = { x: 700, y: 400 };

describe('placing tool', () => {
  it('NOT-01 AK1: with a click should place the object there', () => {
    const pointer = new TestPointer(createBoard(), place(note));

    pointer.click(at);

    expect(pointer.effects).toEqual([{ type: 'place', template: note, at }]);
  });

  it('OBJ-02 AK1: with a drag should give a text the width of the drag', () => {
    const pointer = new TestPointer(createBoard(), place(text));

    pointer.down(at).move({ x: 1000, y: 450 }).up({ x: 1000, y: 450 });

    expect(pointer.last('create')).toMatchObject({
      template: { props: { width: 300, sizing: 'fixed', fontSize: 24 } },
      corner: at,
    });
  });

  it('with Escape while spanning a text should leave nothing', () => {
    const pointer = new TestPointer(createBoard(), place(text));

    pointer.down(at).move({ x: 1000, y: 450 }).escape();

    expect(pointer.effects.at(-1)).toEqual({ type: 'marquee', area: null });
  });
});

describe('drawing a shape', () => {
  it('ZFL-10 AK1, OBJ-14 AK2: with a click should place it in its usual size around the pointer', () => {
    const pointer = new TestPointer(createBoard(), place(shape));

    pointer.click(at);

    expect(pointer.effects).toEqual([{ type: 'place', template: shape, at }]);
  });

  it('with a drag should give it the size of the drag', () => {
    const pointer = new TestPointer(createBoard(), place(shape));

    pointer.down(at).move({ x: 760, y: 430 }).up({ x: 1000, y: 450 });

    expect(pointer.last('draw')?.template.props).toMatchObject({ width: 60, height: 30 });
    expect(pointer.last('create')).toMatchObject({
      template: { props: { width: 300, height: 50, fill: 'white' } },
      corner: at,
    });
  });

  it('with a drag to the upper left should span the shape from there', () => {
    const pointer = new TestPointer(createBoard(), place(shape));

    pointer.down(at).move({ x: 600, y: 350 }).up({ x: 600, y: 350 });

    expect(pointer.last('create')).toMatchObject({
      template: { props: { width: 100, height: 50 } },
      corner: { x: 600, y: 350 },
    });
  });

  it('OBJ-14 AK2: with Shift should span a square along the longer side', () => {
    const pointer = new TestPointer(createBoard(), place(shape));

    pointer.down(at).move({ x: 610, y: 390 }, { shift: true });

    expect(pointer.last('draw')).toMatchObject({
      template: { props: { width: 90, height: 90 } },
      corner: { x: 610, y: 310 },
    });
  });

  it('with a flat drag should keep a height that can be seen', () => {
    const pointer = new TestPointer(createBoard(), place(shape));

    pointer.down(at).move({ x: 900, y: 401 }).up({ x: 900, y: 401 });

    expect(pointer.last('create')?.template.props).toMatchObject({ width: 200, height: 4 });
  });

  it('with a tiny drag on a much enlarged board should count as a click', () => {
    const toBoard = ({ x, y }: { x: number; y: number }) => ({ x: x / 10, y: y / 10 });
    const pointer = new TestPointer(createBoard({ context: { toBoard } }), place(shape));

    pointer.down(at).move({ x: 720, y: 410 }).up({ x: 720, y: 410 });

    expect(pointer.effects.slice(-2)).toEqual([
      { type: 'withdraw' },
      { type: 'place', template: shape, at: { x: 70, y: 40 } },
    ]);
  });

  it('with Escape should leave nothing', () => {
    const pointer = new TestPointer(createBoard(), place(shape));

    pointer.down(at).move({ x: 1000, y: 450 }).escape().up(at);

    expect(pointer.effects.at(-1)).toEqual({ type: 'withdraw' });
    expect(pointer.kinds).not.toContain('create');
  });
});

describe('lining up new objects', () => {
  const guides: readonly Guide[] = [{ type: 'line', axis: 'x', at: 0, from: 0, to: 9 }];
  const snap = (): Snap => ({ by: { x: -3, y: 2 }, guides });
  const corner = (point: Point): Point => point;
  const context = { snapping: { move: snap, place: snap, resize: snap, corner } };

  it('ZFL-07 AK1: with a click close to a neighbour should place the object in line with it', () => {
    const pointer = new TestPointer(createBoard({ context }), place(note));

    pointer.click(at);

    expect(pointer.last('place')?.at).toEqual({ x: 697, y: 402 });
  });

  it('ZFL-10 AK2: with a drag from the toolbar should show it in line with its neighbour', () => {
    const pointer = new TestPointer(createBoard({ context }), place(note));

    pointer.down(at).move({ x: 800, y: 500 });

    expect(pointer.last('offer')).toMatchObject({ at: { x: 797, y: 502 }, guides });
  });

  it('OBJ-14 AK9: with a shape being drawn should line up the corner at the pointer', () => {
    const pointer = new TestPointer(createBoard({ context }), place(shape));

    pointer.down(at).move({ x: 800, y: 500 });

    expect(pointer.last('draw')).toMatchObject({
      template: { props: { width: 97, height: 102 } },
      corner: at,
      guides,
    });
  });

  it('ZFL-07 AK2: with Ctrl held should follow the pointer exactly', () => {
    const pointer = new TestPointer(createBoard({ context }), place(shape), { exact: true });

    pointer.down(at).move({ x: 800, y: 500 });

    expect(pointer.last('draw')).toMatchObject({
      template: { props: { width: 100, height: 100 } },
      guides: [],
    });
  });
});

describe('drawing a frame', () => {
  it('OBJ-05: with a drag should give it the size of the drag', () => {
    const pointer = new TestPointer(createBoard(), place(frame));

    pointer.down(at).move({ x: 900, y: 500 }).up({ x: 1000, y: 550 });

    expect(pointer.last('create')).toMatchObject({
      template: { kind: 'frame', props: { width: 300, height: 150 } },
      corner: at,
    });
  });
});

describe('drawing a connector', () => {
  const end = { x: 900, y: 500 };

  it('OBJ-14 AK10: with a drag should lead it from where the drag began to where it ended', () => {
    const pointer = new TestPointer(createBoard(), place(connector));

    pointer.down(at).move({ x: 800, y: 450 }).up(end);

    expect(pointer.last('connect')).toEqual({
      type: 'connect',
      from: { point: at },
      to: end,
      isExact: false,
      isInSteps: false,
    });
    expect(pointer.effects.at(-1)).toEqual({ type: 'finish_connect', at: end });
  });

  it('OBJ-14 AK10: with two clicks should lead it from the first to the second', () => {
    const pointer = new TestPointer(createBoard(), place(connector));

    pointer.click(at).move({ x: 800, y: 450 }).click(end);

    expect(pointer.last('connect')).toEqual({
      type: 'connect',
      from: { point: at },
      to: end,
      isExact: false,
      isInSteps: false,
    });
    expect(pointer.kinds.filter((kind) => kind === 'finish_connect')).toHaveLength(1);
  });

  it('with Escape after the first click should leave nothing', () => {
    const pointer = new TestPointer(createBoard(), place(connector));

    pointer.click(at).move(end).escape();

    expect(pointer.effects.at(-1)).toEqual({ type: 'cancel_connect' });
  });
});

describe('dragging a connector from the toolbar', () => {
  function carrying(context: Partial<ToolContext> = {}): TestPointer {
    const pointer = new TestPointer(createBoard({ context }), place(connector));
    pointer.runner.adopt(carryNew(connector, 1), {} as ToolContext);
    return pointer;
  }

  it('ZFL-10 AK7: with letting go over the board should begin the line there', () => {
    const pointer = carrying();

    pointer.move(at).up(at).move({ x: 900, y: 500 });

    expect(pointer.effects).toEqual([
      {
        type: 'connect',
        from: { point: at },
        to: { x: 900, y: 500 },
        isExact: false,
        isInSteps: false,
      },
    ]);
  });

  it('ZFL-10 AK3: with letting go over the toolbar should leave nothing', () => {
    const pointer = carrying({ isCovered: () => true });

    pointer.move(at).up(at).move({ x: 900, y: 500 });

    expect(pointer.effects).toEqual([]);
  });
});

describe('dragging from the toolbar', () => {
  function carrying(context: Partial<ToolContext> = {}): TestPointer {
    const pointer = new TestPointer(createBoard({ context }), place(note));
    pointer.runner.adopt(carryNew(note, 1), {} as ToolContext);
    return pointer;
  }

  it('ZFL-10 AK2: with a drag should show the real object under the pointer', () => {
    const pointer = carrying().move(at);

    expect(pointer.effects).toEqual([{ type: 'offer', template: note, at, guides: [] }]);
  });

  it('ZFL-10 AK1: with letting go over the board should place the object there', () => {
    const pointer = carrying().move(at).up(at);

    expect(pointer.effects.at(-1)).toEqual({ type: 'place', template: note, at });
  });

  it('ZFL-10 AK3: with letting go over the toolbar should leave nothing', () => {
    const pointer = carrying({ isCovered: () => true })
      .move(at)
      .up(at);

    expect(pointer.effects.at(-1)).toEqual({ type: 'withdraw' });
  });

  it('ZFL-10 AK3: with Escape should leave nothing', () => {
    const pointer = carrying().move(at).escape().up(at);

    expect(pointer.effects.at(-1)).toEqual({ type: 'withdraw' });
  });
});
