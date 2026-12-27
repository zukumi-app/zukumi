import type { BoardObject } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { EngineSettings, ObjectTemplate } from '../contract.ts';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { Hand } from './hand.ts';
import { Previews } from './previews.ts';
import { Neighbourhood } from './snapping.ts';
import { Viewport } from './viewport.ts';

const template: ObjectTemplate<'note'> = {
  kind: 'note',
  props: { format: 'normal', scale: 1, color: 'straw', rotation: 0, fontSizeLimit: null },
};

/** Shows the board from -500, -300 to 500, 300. */
function setUp(...objects: BoardObject[]) {
  return setUpWith({}, ...objects);
}

function setUpWith(settings: Pick<EngineSettings, 'snapping' | 'grid'>, ...objects: BoardObject[]) {
  const document = new TestDocument(...objects);
  const scene = new Scene(() => undefined);
  scene.load(document);
  const viewport = new Viewport();
  viewport.resize(1000, 600);
  const [hand, previews] = [new Hand(), new Previews(scene, () => 'new')];
  const neighbourhood = new Neighbourhood(
    { sceneFor: () => scene, viewport, hand, previews },
    { document, settings },
  );
  return { neighbourhood, viewport, previews };
}

const moving = testObject('a', 'note', { x: -400, y: -250 });

describe('neighbours', () => {
  it('ZFL-07 AK1, OBJ-14 AK9: with an edge close to that of a visible object should snap to it', () => {
    const { neighbourhood } = setUp(moving, testObject('b', 'note', { x: 0, y: 50 }));

    const { by, guides } = neighbourhood.move(['a'], { x: 397, y: 10 }, false);

    expect(by).toEqual({ x: 3, y: 0 });
    expect(guides).toContainEqual({ type: 'line', axis: 'x', at: 0, from: -240, to: 250 });
  });

  it('ZFL-07 AK1: with the only object in line out of sight should not snap', () => {
    const { neighbourhood } = setUp(moving, testObject('b', 'note', { x: 0, y: 5000 }));

    const { by } = neighbourhood.move(['a'], { x: 397, y: 10 }, false);

    expect(by).toEqual({ x: 0, y: 0 });
  });

  it('ZFL-07 AK1: with the board enlarged should need to come closer', () => {
    const { neighbourhood, viewport } = setUp(moving, testObject('b', 'note', { x: 0, y: 50 }));
    viewport.camera.view = { center: { x: 0, y: 0 }, zoom: 2 };

    const { by } = neighbourhood.move(['a'], { x: 397, y: 10 }, false);

    expect(by.x).toBe(0);
  });

  it('OBJ-05 AK1: with a frame moved should not snap to what it holds', () => {
    const { neighbourhood } = setUp(
      testObject('frame', 'frame', { x: -400, y: -250, width: 500, height: 400 }),
      testObject('held', 'note', { x: -300, y: -200, parent: 'frame' }),
    );

    const snap = neighbourhood.move(['frame'], { x: 98, y: 0 }, false);

    expect(snap).toEqual({ by: { x: 0, y: 0 }, guides: [] });
  });

  it('OBJ-14 AK9: with copies should also line up with the original', () => {
    const { neighbourhood } = setUp(moving);

    const { by } = neighbourhood.move(['a'], { x: 300, y: 4 }, true);

    expect(by).toEqual({ x: 0, y: -4 });
  });

  it('OBJ-14 AK9: with a new object should snap by its edges, not by the pointer', () => {
    const { neighbourhood } = setUp(moving);

    // Its left edge is 2 units away from the right one of the note.
    const { by } = neighbourhood.place(template, { x: -98, y: 200 });

    expect(by.x).toBe(-2);
  });

  it('with a new object shown already should not snap to itself', () => {
    const { neighbourhood, previews } = setUp();
    previews.offer(template, { x: 0, y: 0 });

    const snap = neighbourhood.place(template, { x: 3, y: 3 });

    expect(snap).toEqual({ by: { x: 0, y: 0 }, guides: [] });
  });

  it('with only a connector in the hand should not snap', () => {
    const { neighbourhood } = setUp(testObject('c', 'connector'), moving);

    const snap = neighbourhood.move(['c'], { x: 1, y: 1 }, false);

    expect(snap.guides).toEqual([]);
  });
});

describe('chosen strength and grid', () => {
  const neighbour = testObject('b', 'note', { x: 0, y: 50 });

  it.each([
    { snapping: 'off', by: 0 },
    { snapping: 'soft', by: 0 },
    { snapping: 'strong', by: 10 },
  ] as const)('PER-05 AK2: with "$snapping" and 10 pixels away should move by $by', (chosen) => {
    const { neighbourhood } = setUpWith({ snapping: chosen.snapping }, moving, neighbour);

    const { by } = neighbourhood.move(['a'], { x: 390, y: 10 }, false);

    expect(by.x).toBe(chosen.by);
  });

  it('PER-05 AK2: with a grid should lay objects down on its lines', () => {
    const { neighbourhood } = setUpWith({ grid: { size: 20 } }, moving);

    const { by, guides } = neighbourhood.move(['a'], { x: 113, y: -4 }, false);

    expect({ x: -400 + 113 + by.x, y: -250 - 4 + by.y }).toEqual({ x: -280, y: -260 });
    expect(guides).toEqual([]);
  });

  it('PER-05 AK2: with a neighbour close should prefer it to the grid', () => {
    const { neighbourhood } = setUpWith({ grid: { size: 64 } }, moving, neighbour);

    const { by } = neighbourhood.move(['a'], { x: 397, y: 10 }, false);

    // In line with the left edge at 0 on one axis, on the grid on the other one.
    expect({ x: -3 + by.x, y: -240 + by.y }).toEqual({ x: 0, y: -256 });
  });

  it('PER-05 AK2: with an edge dragged should end it on the grid', () => {
    const { neighbourhood } = setUpWith({ grid: { size: 20 } });
    const rect = { x: 3, y: 0, width: 104, height: 50 };

    const { by } = neighbourhood.resize(rect, { x: 1, y: 0 }, { objects: [], keepsRatio: false });

    expect(by).toEqual({ x: -7, y: 0 });
  });
});
