import type { Point, PresentPerson } from '@zukumi/model';
import { expect, it } from 'vitest';
import { createPalette } from '../render/palette.ts';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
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
function setUp() {
  const drawn = { pictures: 0, objects: 0, people: 0 };
  const ignored = () => undefined;
  const pencil = {
    setTransform: ignored,
    beginPath: ignored,
    fill: ignored,
    strokeRect: ignored,
    clearRect: () => (drawn.pictures += 1),
    fillRect: () => (drawn.objects += 1),
    arc: () => (drawn.people += 1),
  };
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: 200,
    clientHeight: 120,
    getContext: () => pencil,
    setPointerCapture: ignored,
  });
  const scene = new Scene(() => undefined);
  scene.load(new TestDocument(testObject('a', 'note'), testObject('b', 'note', { x: 300 })));
  const viewport = new Viewport();
  viewport.resize(800, 600);
  const looks: Point[] = [];
  const overview = new Overview(
    // Only what the map needs from a canvas, as there is no document here.
    canvas as unknown as HTMLCanvasElement,
    scene,
    viewport,
    { people, palette },
    (center) => looks.push(center),
  );
  return { canvas, drawn, looks, viewport, overview };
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
