import type { Locator, Page } from '@playwright/test';

export type Color = readonly [red: number, green: number, blue: number];

/** Every colour on the page within a rectangle, each one once. What nobody sees is not there. */
async function colorsIn(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
): Promise<Color[]> {
  // A page in the background does not draw.
  await page.bringToFront();
  const png = (await page.screenshot({ clip, scale: 'css' })).toString('base64');
  return page.evaluate(async (picture) => {
    const bytes = Uint8Array.from(atob(picture), (character) => character.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
    if (context === null) throw new Error('No canvas to read the picture with');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    const seen = new Set<number>();
    for (let index = 0; index < data.length; index += 4) {
      const [red = 0, green = 0, blue = 0] = data.subarray(index, index + 3);
      seen.add(red * 65_536 + green * 256 + blue);
    }
    return Array.from(seen, (color): [number, number, number] => [
      color >> 16,
      (color >> 8) & 255,
      color & 255,
    ]);
  }, png);
}

/** Whether a colour is somewhere on an element, or up to so many pixels around it. */
export async function shows(element: Locator, color: Color, around = 0): Promise<boolean> {
  const box = await boxOf(element);
  const colors = await colorsIn(element.page(), {
    x: box.x - around,
    y: box.y - around,
    width: box.width + 2 * around,
    height: box.height + 2 * around,
  });
  return colors.some((each) => difference(each, color) < 4);
}

export async function colorAt(page: Page, x: number, y: number): Promise<Color> {
  const [color] = await colorsIn(page, { x: Math.round(x), y: Math.round(y), width: 1, height: 1 });
  if (color === undefined) throw new Error('Nothing was drawn there');
  return color;
}

/** Colour of an object at shares of its width and height. */
export async function colorOn(object: Locator, across: number, down: number): Promise<Color> {
  const box = await boxOf(object);
  return colorAt(object.page(), box.x + across * box.width, box.y + down * box.height);
}

/**
 * How dark and how colourful an object gets, from 0 to 255. An empty box is neither. What lies around
 * it counts as well if asked for, for example the title of a frame.
 */
export async function inkOn(
  object: Locator,
  around = 0,
): Promise<{ darkness: number; colour: number }> {
  const box = await boxOf(object);
  // Without the edge, where the marks of a selection lie.
  const share = around > 0 ? 0 : 0.04;
  const [across, down] = [box.width * share - around, box.height * share - around];
  const colors = await colorsIn(object.page(), {
    x: box.x + across,
    y: box.y + down,
    width: Math.max(1, box.width - 2 * across),
    height: Math.max(1, box.height - 2 * down),
  });
  return {
    darkness: darknessOf(colors),
    colour: colors.reduce(
      (most, color) => Math.max(most, Math.max(...color) - Math.min(...color)),
      0,
    ),
  };
}

/** How dark a part of the page gets, from 0 to 255. Paper stays below 40, and words are above 100. */
export async function darknessIn(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
): Promise<number> {
  return darknessOf(await colorsIn(page, clip));
}

const darknessOf = (colors: readonly Color[]): number =>
  colors.reduce((most, color) => Math.max(most, 255 - Math.max(...color)), 0);

/** The largest difference in one of the three channels. */
export function difference(one: Color, other: Color): number {
  return Math.max(...one.map((value, channel) => Math.abs(value - (other[channel] ?? 0))));
}

async function boxOf(
  object: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await object.boundingBox();
  if (box === null) throw new Error('The object is not visible');
  return box;
}
