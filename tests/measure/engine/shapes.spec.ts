import { expect, type Page } from '@playwright/test';
import { test } from '../coverage.ts';
import { sampleObject } from '../../../packages/engine/dev/sample.ts';
import { createPalette, parseColor } from '../../../packages/engine/src/render/palette.ts';
import {
  distanceToShape,
  type Point,
  shapeVariants,
  turnPoint,
} from '../../../packages/model/src/index.ts';
import { openPlayground, quiet } from './playground.ts';

/** Compares the pixels of the graphics card with the distances the model calculates. */
const SIZE = { width: 180, height: 120 };
const LINE_WIDTH = 6;
/** Edges are smooth, and at 125 % an object may start between two pixels. */
const SMOOTH = 1.5;
/** Steps that fall on every part of a pixel. */
const STEP = 3.7;
/** Around a shape: all of it when turned by 30 degrees, but nothing of its neighbours. */
const REACH = { x: 24, y: 42 };
/** Dots of the ground. */
const GRID = { spacing: 64, reach: 3 };

type Part = 'line' | 'area' | 'ground';
type Color = readonly number[];

const palette = createPalette('light');
const bytesOf = (value: string): Color =>
  parseColor(value)
    .slice(0, 3)
    .map((part) => part * 255);
const colors: Readonly<Record<Part, Color>> = {
  line: bytesOf(palette.css('ink')),
  area: bytesOf(palette.css('note-straw')),
  ground: bytesOf(palette.css('canvas')),
};

interface Place extends Point {
  readonly variant: string;
  readonly part: Part;
}

const spots = shapeVariants.map((variant, index) => ({
  variant,
  x: 50.3 + (index % 5) * 225,
  y: 60.6 + Math.floor(index / 5) * 215,
}));

/** Places on the page with what belongs there, without those at an edge or on a dot. */
function placesFor(rotation: number): Place[] {
  const steps = (side: number, reach: number): number[] =>
    Array.from(
      { length: Math.floor((side + 2 * reach) / STEP) },
      (_, index) => index * STEP - reach,
    );
  const [columns, rows] = [steps(SIZE.width, REACH.x), steps(SIZE.height, REACH.y)];
  const middle = { x: SIZE.width / 2, y: SIZE.height / 2 };
  return spots.flatMap(({ variant, x, y }) =>
    rows.flatMap((down) =>
      columns.flatMap((right) => {
        const within = { x: right, y: down };
        const unturned = turnPoint(within, middle, -rotation);
        const distance = distanceToShape(variant, SIZE.width, SIZE.height, unturned);
        const beyondLine = Math.abs(distance) - LINE_WIDTH / 2;
        const place = { x: x + within.x, y: y + within.y };
        if (Math.abs(beyondLine) < SMOOTH || isOnDot(place)) return [];
        const beside = distance < 0 ? 'area' : 'ground';
        return [{ ...place, variant, part: beyondLine < 0 ? 'line' : beside } as const];
      }),
    ),
  );
}

function isOnDot({ x, y }: Point): boolean {
  const besideDot = (at: number): number =>
    Math.abs(at - Math.round(at / GRID.spacing) * GRID.spacing);
  return Math.hypot(besideDot(x), besideDot(y)) < GRID.reach;
}

async function showShapes(page: Page, props: object): Promise<void> {
  await openPlayground(page, 'bare&count=0');
  const objects = spots.map(({ variant, x, y }, index) =>
    sampleObject(
      index + 1,
      'shape',
      {
        ...{ x, y, variant, ...SIZE, order: `V${index.toString(36).padStart(5, '0')}V` },
        ...{ fill: 'straw', stroke: 'ink', strokeWidth: LINE_WIDTH, strokeStyle: 'solid' },
        ...props,
      },
      '',
    ),
  );
  await page.evaluate((shown) => {
    window.playground.loadObjects(shown);
    // One board unit per pixel, both counted from the upper left corner.
    const center = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    window.playground.engine.camera.jumpTo({ center, zoom: 1 });
  }, objects);
  await quiet(page);
}

async function colorsAt(page: Page, places: readonly Point[]): Promise<Color[]> {
  const png = (await page.screenshot({ scale: 'device' })).toString('base64');
  return page.evaluate(
    async ([data, wanted]) => {
      const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
      if (context === null) throw new Error('No canvas context for reading pixels.');
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      const ratio = window.devicePixelRatio;
      return wanted.map(({ x, y }) => {
        const start = (Math.floor(y * ratio) * image.width + Math.floor(x * ratio)) * 4;
        return Array.from(pixels.subarray(start, start + 3));
      });
    },
    [png, places.map(({ x, y }) => ({ x, y }))] as const,
  );
}

function differenceOf(a: Color, b: Color): number {
  return Math.max(...a.map((part, index) => Math.abs(part - (b[index] ?? 0))));
}

function partOf(color: Color): Part {
  return (['line', 'area', 'ground'] as const).reduce((best, part) =>
    differenceOf(color, colors[part]) < differenceOf(color, colors[best]) ? part : best,
  );
}

for (const rotation of [0, 30]) {
  test(`OBJ-03: with every shape turned by ${String(rotation)} degrees should show line and area where the model has them`, async ({
    page,
  }) => {
    const places = placesFor(rotation);
    await showShapes(page, { rotation });

    const seen = await colorsAt(page, places);

    const wrong = places.flatMap(({ variant, x, y, part }, index) => {
      const shown = partOf(seen[index] ?? []);
      return shown === part ? [] : [`${variant} at ${x.toFixed(1)}, ${y.toFixed(1)}: ${shown}`];
    });
    expect(new Set(places.map(({ variant, part }) => `${variant} ${part}`)).size).toBe(45);
    expect(wrong).toEqual([]);
  });
}

test('OBJ-03: with half transparent shapes should show no seams within an area', async ({
  page,
}) => {
  const opacity = 0.5;
  const places = placesFor(0).filter(({ part }) => part === 'area');
  await showShapes(page, { opacity });

  const seen = await colorsAt(page, places);

  const mixed = colors.area.map((part, index) => (part + (colors.ground[index] ?? 0)) * opacity);
  const farthest = Math.max(...seen.map((color) => differenceOf(color, mixed)));
  expect(places.length).toBeGreaterThan(1_000);
  expect(farthest).toBeLessThanOrEqual(2);
});
