import type { BoardObject } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { Hand } from './hand.ts';
import { Previews } from './previews.ts';
import { Neighbourhood } from './snapping.ts';
import { Viewport } from './viewport.ts';
import { range } from '../range.ts';

/** Shows the board from -500, -300 to 500, 300. */
function setUp(...objects: BoardObject[]) {
  const document = new TestDocument(...objects);
  const scene = new Scene(() => undefined);
  scene.load(document);
  const viewport = new Viewport();
  viewport.resize(1000, 600);
  const [hand, previews] = [new Hand(), new Previews(scene, () => 'new')];
  const neighbourhood = new Neighbourhood(
    { sceneFor: () => scene, viewport, hand, previews },
    { document, settings: {} },
  );
  return { neighbourhood };
}

const moving = testObject('a', 'note', { x: -400, y: -250 });

describe('neighbours on a full board', () => {
  it('ZFL-07 AK1: with a crowded board should line up with the closest objects only', () => {
    // The far note is in line and the lowest layer, but enough others are closer.
    const crowd = range(200).map((index) =>
      testObject(`c${String(index)}`, 'note', {
        x: -150 + index * 0.01,
        y: -190,
        scale: 0.5,
        order: 'V00001',
      }),
    );
    const far = testObject('far', 'note', { x: 7, y: 290 });
    const by = { x: 404, y: 60 };

    const [alone, crowded] = [setUp(moving, far), setUp(moving, far, ...crowd)].map(
      ({ neighbourhood }) => neighbourhood.move(['a'], by, false).by.x,
    );

    expect([alone, crowded]).toEqual([3, 0]);
  });

  it('ZFL-07 AK1: with only a connector being moved should not line up', () => {
    const ends = {
      start: { object: null, anchor: null, x: -397, y: 0 },
      end: { object: null, anchor: null, x: 100, y: 0 },
    };
    const { neighbourhood } = setUp(moving, testObject('l', 'connector', ends));

    expect(neighbourhood.move(['l'], { x: 0, y: 0 }, false)).toEqual({
      by: { x: 0, y: 0 },
      guides: [],
    });
  });
});
