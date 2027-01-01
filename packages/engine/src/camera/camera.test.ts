import { expect, it } from 'vitest';
import { Camera } from './camera.ts';

const fit = { margin: 90, maxZoom: 1 };
const farAway = { x: 9000, y: 4000, width: 800, height: 600 };

function createCamera(): Camera {
  const camera = new Camera();
  camera.size = { width: 1000, height: 600 };
  return camera;
}

it('ZFL-01 AK2: with a place to show should be there at once', () => {
  const camera = createCamera();

  camera.fit(farAway, fit);

  expect(camera.view.center).toEqual({ x: 9400, y: 4300 });
});

it('ZFL-01 AK2: with a hidden object to reveal should show it at once', () => {
  const camera = createCamera();

  camera.reveal({ x: 900, y: 0, width: 200, height: 200 });

  const { x, width } = camera.visible;
  expect(x + width).toBeGreaterThanOrEqual(1100);
});

it('WRK-11 AK1: with a slide should fill what the bars leave free', () => {
  const camera = createCamera();
  camera.setObstacles([{ x: 200, y: 0, width: 600, height: 52 }]);

  camera.fill({ x: 0, y: 0, width: 160, height: 90 });

  const { y, height } = camera.visible;
  const top = -y * camera.view.zoom;
  const bottom = (y + height - 90) * camera.view.zoom;
  expect(top).toBeCloseTo(52 + 16);
  expect(bottom).toBeCloseTo(16);
});

it('WRK-11 AK1: with a very large slide on a phone should still show all of it', () => {
  const camera = createCamera();
  camera.size = { width: 390, height: 844 };
  const slide = { x: 0, y: 0, width: 100_000, height: 60_000 };

  camera.fill(slide);

  const { x, y, width, height } = camera.visible;
  expect(x).toBeLessThan(0);
  expect(y).toBeLessThan(0);
  expect(x + width).toBeGreaterThan(slide.width);
  expect(y + height).toBeGreaterThan(slide.height);
});

it('NOT-06 AK1: with something hidden that fits should move there without zooming', () => {
  const camera = createCamera();

  camera.include({ x: 900, y: 0, width: 200, height: 200 }, 1);

  const { x, width } = camera.visible;
  expect(camera.view.zoom).toBe(1);
  expect(x + width).toBeGreaterThanOrEqual(1100);
});

it('NOT-06 AK1: with something larger than the view should zoom out until all of it shows', () => {
  const camera = createCamera();

  camera.include({ x: 0, y: 0, width: 4000, height: 600 }, 1);

  expect(camera.visible.x).toBeLessThanOrEqual(0);
  expect(camera.visible.x + camera.visible.width).toBeGreaterThanOrEqual(4000);
});

it('ZFL-11 AK3: with something larger than the view should keep a gap to the toolbar', () => {
  const camera = createCamera();
  const { width, height } = camera.size;
  camera.setObstacles([{ x: 100, y: height - 80, width: width - 200, height: 80 }]);
  const tall = { x: 0, y: 0, width: 100, height: 2 * height };

  camera.include(tall, 1);

  const { y } = camera.toScreen({ x: 0, y: tall.height });
  expect(height - 80 - y).toBeCloseTo(48, 6);
});

it.each([
  ['fits', 200],
  ['is larger than the view', 4_000],
])(
  'OBJ-13 AK1: with something of the page above an object that %s should keep room for it',
  (_, height) => {
    const camera = createCamera();
    const { top } = camera.covered;

    camera.include({ x: 0, y: -900, width: 100, height }, 1, 104);

    expect(camera.toScreen({ x: 0, y: -900 }).y).toBeCloseTo(top + 104, 6);
  },
);

it('ZFL-11 AK3: with something that only fits smaller should keep in sight what was in the middle', () => {
  const camera = createCamera();
  const { width, height } = camera.size;
  const before = camera.visible;
  const middle = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
  // Higher than the view and right beside it, as a new object would be.
  const beside = { x: middle.x - 0.8 * width, y: middle.y, width: 0.6 * width, height };

  camera.include(beside, 1, 104);

  const { x, y } = camera.toScreen(middle);
  expect(camera.view.zoom).toBeLessThan(1);
  expect(camera.toScreen(beside).x).toBeCloseTo(48, 6);
  expect(x).toBeLessThan(width);
  expect(y).toBeGreaterThan(0);
});

it('ZFL-01 AK4: with a hand on the board should not jump by itself', () => {
  const camera = createCamera();
  camera.isHeld = true;
  const { view } = camera;

  camera.reveal(farAway);

  expect(camera.view).toBe(view);
});

it('ZFL-01 AK1: with several zoom steps should keep the point below the pointer', () => {
  const camera = createCamera();
  const anchor = { x: 200, y: 100 };
  const before = camera.toBoard(anchor);

  camera.zoom(1.35, anchor);
  camera.zoom(1.35, anchor);

  const { x, y } = camera.toScreen(before);
  expect(x).toBeCloseTo(anchor.x, 6);
  expect(y).toBeCloseTo(anchor.y, 6);
});

/** What a page 1280 px wide has left when the browser enlarges it to 400 %, with bars at both edges. */
function createSmallCamera(): Camera {
  const camera = new Camera();
  camera.size = { width: 320, height: 200 };
  camera.setObstacles([
    { x: 40, y: 0, width: 240, height: 60 },
    { x: 12, y: 128, width: 296, height: 60 },
  ]);
  return camera;
}

it('BAR-06 AK3: with bars that leave hardly any room should still show a note large enough to find', () => {
  const camera = createSmallCamera();
  const note = { x: 600, y: 400, width: 200, height: 200 };

  camera.include(note, 1.5, 110);

  const middle = camera.toScreen({ x: 700, y: 500 });
  expect(camera.view.zoom).toBeCloseTo(1 / 3, 6);
  expect(middle.y).toBeGreaterThan(60);
  expect(middle.y).toBeLessThan(128);
});

it('BAR-06 AK3: with hardly any room and a smaller zoom chosen should not enlarge the board', () => {
  const camera = createSmallCamera();
  camera.view = { center: { x: 0, y: 0 }, zoom: 0.2 };

  camera.include({ x: 600, y: 400, width: 200, height: 200 }, 1.5);

  expect(camera.view.zoom).toBe(0.2);
});
