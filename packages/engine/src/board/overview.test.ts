import type { BoardObject, Point, PresentPerson } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { createPalette } from '../render/palette.ts';
import { Scene } from '../scene/scene.ts';
import { quietPencil, TestDocument, testObject } from '../test-support.ts';
import { TestMapCanvas, testSurface } from '../minimap/test-support.ts';
import { Overview } from './overview.ts';
import { Viewport } from './viewport.ts';

const palette = createPalette('light');
const other: PresentPerson = {
  connection: 'c1',
  account: 'p1',
  name: 'Person B',
  color: 'plum',
  label: null,
  presence: { pointer: { x: 10, y: 10 }, selection: [], writing: null, moving: null },
};

const people = [other];

/** Counts what is drawn on a map of 200 by 120 pixels, which shows a view of 800 by 600. */
function setUp(...others: BoardObject[]) {
  const drawn = { pictures: 0, objects: 0, people: 0 };
  const views: number[] = [];
  const pencil = {
    ...quietPencil,
    strokeRect: (x: number) => {
      views.push(x);
    },
    clearRect: () => {
      drawn.pictures += 1;
    },
    arc: () => {
      drawn.people += 1;
    },
  };
  const sheet = {
    ...{ ...quietPencil, strokeRect: () => undefined, arc: () => undefined },
    fillRect: () => {
      drawn.objects += 1;
    },
  };
  const canvas = new TestMapCanvas({ width: 200, height: 120 }, () => pencil);
  const surface = testSurface(canvas, sheet);
  const scene = new Scene(() => undefined);
  const document = new TestDocument(
    testObject('a', 'note'),
    testObject('b', 'note', { x: 300 }),
    ...others,
  );
  scene.load(document);
  const viewport = new Viewport();
  viewport.resize(800, 600);
  const looks: Point[] = [];
  const overview = new Overview(surface, { scene, viewport }, { people, palette }, (center) => {
    looks.push(center);
  });
  return { canvas, document, drawn, looks, overview, scene, viewport, views };
}

it('with objects and people should show all of them', () => {
  const { drawn } = setUp();

  expect(drawn).toEqual({ pictures: 1, objects: 2, people: 1 });
});

it('ZFL-02 AK3: with a press before the next frame should look at this place', () => {
  const { canvas, looks } = setUp();
  const middle = { offsetX: 100, offsetY: 60, button: 0, pointerId: 1 };

  canvas.dispatchEvent(Object.assign(new Event('pointerdown'), middle));

  // The view reaches from -400 to 400, and the right note up to 500.
  expect(looks).toEqual([{ x: 50, y: 0 }]);
});

it('with nothing changed should not draw again', () => {
  const { drawn, overview } = setUp();

  overview.draw(people, palette);

  expect(drawn.pictures).toBe(1);
});

it('with the view moved should draw the new place', () => {
  const { drawn, overview, viewport } = setUp();

  viewport.camera.pan({ x: 50, y: 0 });
  overview.draw(people, palette);

  expect(drawn.pictures).toBe(2);
});

describe('objects on the map', () => {
  /** Around everything the view shows, so that the map keeps its scale. */
  const corners = [
    testObject('c', 'note', { x: -3000, y: -3000 }),
    testObject('d', 'note', { x: 3000, y: 3000 }),
  ];

  it('with the view moving among them should be drawn once, and the view each time', () => {
    const { drawn, overview, viewport, views } = setUp(...corners);

    for (let step = 0; step < 100; step += 1) {
      viewport.camera.pan({ x: -5, y: 0 });
      overview.draw(people, palette);
    }

    expect(drawn).toEqual({ pictures: 101, objects: 4, people: 101 });
    expect(new Set(views).size).toBe(101);
  });

  it('with one of them changed should be drawn again', () => {
    const { document, drawn, overview, scene } = setUp(...corners);
    document.put(testObject('a', 'note', { x: 50 }));
    scene.refresh(['a']);

    overview.draw(people, palette);

    expect(drawn.objects).toBe(8);
  });

  it('with other colours should be drawn again', () => {
    const { drawn, overview } = setUp(...corners);

    overview.draw(people, createPalette('dark'));

    expect(drawn.objects).toBe(8);
  });

  it('with the view leaving them behind should be drawn in the new scale', () => {
    const { drawn, overview, viewport } = setUp(...corners);

    viewport.camera.pan({ x: 9000, y: 0 });
    overview.draw(people, palette);

    expect(drawn.objects).toBe(8);
  });
});
