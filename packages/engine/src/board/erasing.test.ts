import { decodeStroke, encodeStroke, kinds, type BoardObject } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { Erasing } from './erasing.ts';

const straight = [0, 100, 200].map((x) => ({ x, y: 0, pressure: 0.5 }));

/** A horizontal line of 200 units from the given corner. */
function line(id: string, y: number, props: object = {}): BoardObject {
  const points = encodeStroke(straight, { x: 0, y: 0 });
  return testObject(id, 'stroke', { x: 50, y, points, width: 4, color: 'brick', ...props });
}

function open(...objects: BoardObject[]): Erasing {
  const scene = new Scene(() => undefined);
  scene.load(new TestDocument(...objects));
  return new Erasing(scene);
}

const across = { from: { x: 150, y: 80 }, to: { x: 150, y: 120 }, radius: 10 };
let next = 0;
const newId = () => `new-${String((next += 1))}`;

describe('the eraser', () => {
  it('OBJ-06 AK4: with whole lines chosen should delete what it touches and nothing else', () => {
    const erasing = open(line('a', 100), line('b', 300), testObject('note', 'note'));

    erasing.add(across, 'whole');

    expect(erasing.finish(newId)).toEqual([{ op: 'delete', object: 'a' }]);
  });

  it('OBJ-06 AK4: with parts chosen should leave two lines that look the same', () => {
    const erasing = open(line('a', 100));

    erasing.add(across, 'part');
    const [removed, ...pieces] = erasing.finish(newId);

    expect(removed).toEqual({ op: 'delete', object: 'a' });
    expect(pieces).toMatchObject([
      { op: 'create', kind: 'stroke', props: { x: 50, y: 100, color: 'brick', width: 4 } },
      { op: 'create', kind: 'stroke', props: { y: 100, color: 'brick', width: 4 } },
    ]);
    const ends = pieces.map((piece) => {
      if (piece.op !== 'create' || piece.kind !== 'stroke') return null;
      return piece.props.x + (decodeStroke(piece.props.points).at(-1)?.x ?? 0);
    });
    expect(ends[0]).toBeLessThan(140);
    expect(ends[1]).toBeCloseTo(250);
  });

  it('OBJ-06 AK4: with a second pass should go on with what is left', () => {
    const erasing = open(line('a', 100));
    erasing.add(across, 'part');

    erasing.add({ ...across, from: { x: 80, y: 80 }, to: { x: 80, y: 120 } }, 'part');

    expect(erasing.remains()).toHaveLength(3);
    expect(erasing.finish(newId)).toHaveLength(4);
  });

  it('OBJ-06 AK4: with pieces left should create something valid', () => {
    const erasing = open(line('a', 100));
    erasing.add(across, 'part');

    const pieces = erasing.finish(newId).filter(({ op }) => op === 'create');

    for (const piece of pieces) {
      const props = 'props' in piece ? piece.props : null;
      expect(kinds.stroke.createSchema.safeParse(props).success).toBe(true);
    }
  });

  it.each(['locked', 'protected'])(
    'ZFL-09 AK1, AK2: with a %s line should leave it alone',
    (property) => {
      const erasing = open(line('a', 100, { [property]: true }));

      erasing.add(across, 'whole');

      expect(erasing.finish(newId)).toEqual([]);
    },
  );

  it('OBJ-06 AK4: with the gesture given up should have touched nothing', () => {
    const erasing = open(line('a', 100));
    erasing.add(across, 'whole');

    erasing.cancel();

    expect(erasing.finish(newId)).toEqual([]);
  });
});
