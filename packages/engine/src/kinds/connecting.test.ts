import { cornersOf, newObject, shapeVariants, type TurnedRect } from '@zukumi/model';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { anchorOf, contactOf, placeBeside, SIDES } from './connecting.ts';

function shapeAt(props: Parameters<typeof testObject<'shape'>>[2]) {
  const scene = new Scene(() => undefined);
  scene.load(new TestDocument(testObject('a', 'shape', { width: 200, height: 100, ...props })));
  const entry = scene.get('a');
  if (entry === undefined) throw new Error('The shape is missing.');
  return entry;
}

describe('places for connectors', () => {
  it('OBJ-14 AK4: with a rectangle should touch the middles of its sides', () => {
    const shape = shapeAt({ x: 10, y: 20 });

    const contacts = (['top', 'right', 'bottom', 'left'] as const).map((side) =>
      contactOf(shape, side),
    );

    expect(contacts).toEqual([
      { x: 110, y: 20 },
      { x: 210, y: 70 },
      { x: 110, y: 120 },
      { x: 10, y: 70 },
    ]);
  });

  it('OBJ-14 AK4: with a triangle should touch its outline instead of its frame', () => {
    const { x, y } = anchorOf(shapeAt({ variant: 'triangle' }), 'left');

    expect([x, y]).toEqual([expect.closeTo(0.25, 6), 0.5]);
  });

  it('OBJ-14 AK4: with a turned shape should put the points beside its turned sides', () => {
    const shape = shapeAt({ rotation: 90 });

    // Turned clockwise, the right side looks down. The middle stays at 100, 50.
    const { x, y } = placeBeside(shape, 'right', 20);

    expect([x, y]).toEqual([expect.closeTo(100, 9), expect.closeTo(170, 9)]);
    const box: TurnedRect = shape.box;
    expect(Math.max(...cornersOf(box).map((corner) => corner.y))).toBeCloseTo(150, 9);
  });
});

it.each(shapeVariants)(
  'OBJ-04 AK14: with a %s of any size should only name places the server takes',
  async (variant) => {
    const shape = shapeAt({ variant });
    const [object, connector] = [crypto.randomUUID(), crypto.randomUUID()];
    const { props } = testObject(connector, 'connector');
    const length = fc.integer({ min: 16_000, max: 2_000_000 }).map((value) => value / 1000);

    await fc.assert(
      fc.property(length, length, fc.constantFrom(...SIDES), (width, height, side) => {
        const box = { ...shape.box, width, height };
        const anchor = anchorOf({ ...shape, box }, side);
        const end = { object, anchor, x: 0, y: 0 };
        const sent = { ...props, start: end, end };
        const creation = { op: 'create', object: connector, kind: 'connector', props: sent };
        expect(
          newObject({ ...creation, op: 'create' }, null, 0),
          JSON.stringify(anchor),
        ).not.toBeNull();
      }),
      {
        seed: 20_261_228,
        numRuns: 1000,
        examples: [
          [126, 83, 'top'],
          [120.1, 123.1, 'top'],
          [120, 119, 'top'],
          [158, 81, 'top'],
        ],
      },
    );
  },
);
