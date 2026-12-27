import type { Page } from '@playwright/test';
import { hasPicture } from '../../../packages/engine/src/text/characters.ts';
import type { TextCase } from './cases.ts';
import type { Geometry, PixelDifference } from './page/main.ts';

/** In CSS pixels on the screen. */
export const LARGEST_OFFSET = 0.5;

/** Letters as high as this many device pixels are drawn by WebKit without rounding their places. */
const VERY_LARGE = 180;

/** Very large letters may be one device pixel apart in WebKit. This does not go for emoji. */
export async function largestOffsetOf(
  page: Page,
  { paragraphs }: TextCase,
  fontSize: number,
  zoom: number,
): Promise<number> {
  const pixelRatio = await page.evaluate(() => window.devicePixelRatio);
  const isWebKit = page.context().browser()?.browserType().name() === 'webkit';
  const isVeryLarge = fontSize * zoom * pixelRatio >= VERY_LARGE;
  return isWebKit && isVeryLarge && !paragraphs.some(hasPicture)
    ? Math.max(LARGEST_OFFSET, 1 / pixelRatio)
    : LARGEST_OFFSET;
}

export async function openBench(page: Page): Promise<void> {
  await page.goto('/tests/measure/text/page/');
  await page.waitForFunction(() => 'bench' in window);
}

export function show(page: Page, textCase: TextCase, zoom: number): Promise<Geometry> {
  return page.evaluate(([shown, scale]) => window.bench.show(shown, scale), [
    textCase,
    zoom,
  ] as const);
}

/** Takes a picture of the field and one of the canvas and compares them line by line. */
export async function comparePixels(page: Page): Promise<PixelDifference> {
  const clip = await page.evaluate(() => window.bench.stage());
  const pictures: string[] = [];
  for (const layer of ['field', 'canvas'] as const) {
    await page.evaluate((name) => {
      window.bench.only(name);
    }, layer);
    pictures.push((await page.screenshot({ scale: 'device', clip })).toString('base64'));
  }
  return page.evaluate(
    ([field = '', canvas = '']) => window.bench.comparePixels(field, canvas),
    pictures,
  );
}
