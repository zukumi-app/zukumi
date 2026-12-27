import { expect } from '@playwright/test';
import type * as codecModule from '../../../apps/web/app/media/browser-codec.ts';
import { testWithModule } from '../module-page.ts';

declare const tested: typeof codecModule;

const test = testWithModule('app/media/browser-codec.ts');

test('OBJ-07 AK5: with a vector picture without a size should take the one of its view box', async ({
  openPage,
}) => {
  const page = await openPage();

  const result = await page.evaluate(async () => {
    const drawing =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#f00"/></svg>';
    const picture = await tested.browserCodec.decodeVector(new Blob([drawing]));
    const blob = await tested.browserCodec.encode(picture, { width: 80, height: 40 }, 'image/png');
    const pixels = await createImageBitmap(blob);
    return { shown: [picture.width, picture.height], pixels: [pixels.width, pixels.height] };
  });

  expect(result).toEqual({ shown: [40, 20], pixels: [80, 40] });
});

test('OBJ-07 AK1: with a picture made smaller should write it in the wanted size', async ({
  openPage,
}) => {
  const page = await openPage();

  const result = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(300, 150);
    canvas.getContext('2d')?.fillRect(0, 0, 300, 150);
    const picture = await tested.browserCodec.decode(await canvas.convertToBlob());
    const blob = await tested.browserCodec.encode(
      picture,
      { width: 100, height: 50 },
      'image/jpeg',
    );
    const pixels = await createImageBitmap(blob);
    tested.browserCodec.release(picture);
    return { type: blob.type, pixels: [pixels.width, pixels.height] };
  });

  expect(result).toEqual({ type: 'image/jpeg', pixels: [100, 50] });
});
