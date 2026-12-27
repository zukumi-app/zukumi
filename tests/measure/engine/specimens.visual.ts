import { expect, test, type Page } from '@playwright/test';
import { takePicture } from '../../e2e/visual/picture.ts';
import { openPlayground, quiet } from './playground.ts';

type Settings = Parameters<Window['playground']['engine']['update']>[0];

const looks = [
  { name: 'light', settings: { theme: 'light', notePaper: 'flat' }, zoom: 1 },
  { name: 'dark-raised', settings: { theme: 'dark', notePaper: 'raised' }, zoom: 1 },
  { name: 'light-raised-small', settings: { theme: 'light', notePaper: 'raised' }, zoom: 0.25 },
] as const satisfies readonly { name: string; settings: Settings; zoom: number }[];

/** Shows every kind of object, from the upper left corner of the page. */
async function open(page: Page, settings: Settings, zoom: number): Promise<void> {
  await openPlayground(page, 'bare&count=0');
  const height = await page.evaluate(
    ([look, scale]) => {
      const { engine, loadSpecimens } = window.playground;
      engine.update(look);
      const bottom = loadSpecimens();
      const center = { x: window.innerWidth / 2 / scale, y: window.innerHeight / 2 / scale };
      engine.camera.jumpTo({ center, zoom: scale });
      return bottom;
    },
    [settings, zoom] as const,
  );
  expect(height * zoom).toBeLessThan(page.viewportSize()?.height ?? 0);
  await quiet(page);
}

/** Share of the pixels that differ by more than eight of 255 in one of their channels. */
function shareOfDifference(page: Page, pictures: readonly Buffer[]): Promise<number> {
  return page.evaluate(
    async (all) => {
      const [first, second] = await Promise.all(
        all.map(async (data) => {
          const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
          const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
          if (context === null) throw new Error('No canvas context for reading pixels.');
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height).data;
        }),
      );
      if (first === undefined || second?.length !== first.length) return 1;
      let different = 0;
      for (let pixel = 0; pixel < first.length; pixel += 4) {
        const isOther = [0, 1, 2].some(
          (channel) => Math.abs((first[pixel + channel] ?? 0) - (second[pixel + channel] ?? 0)) > 8,
        );
        if (isOther) different += 1;
      }
      return different / (first.length / 4);
    },
    pictures.map((picture) => picture.toString('base64')),
  );
}

for (const { name, settings, zoom } of looks) {
  test(`with every kind of object, ${name}, should look like the reference`, async ({ page }) => {
    await open(page, settings, zoom);

    await takePicture(page, `engine-kinds-${name}`, {});
  });
}

test('PER-10 AK5, NOT-14 AK2: with the same board drawn twice should not differ in a single pixel', async ({
  page,
}) => {
  await open(page, looks[1].settings, 1);
  const first = await page.screenshot();

  await open(page, looks[1].settings, 1);

  expect(await shareOfDifference(page, [first, await page.screenshot()])).toBe(0);
});

test('PER-10 AK5: with a single object in another colour should notice it', async ({ page }) => {
  await open(page, looks[0].settings, 1);
  const before = await page.screenshot();

  await page.evaluate(() => {
    const { document, engine } = window.playground;
    const sticker = [...document().ids()].flatMap((id) => {
      const object = document().get(id);
      return object?.kind === 'sticker' ? object : [];
    })[0];
    if (sticker === undefined) throw new Error('There is no sticker.');
    engine.setDraft({ ...sticker, props: { ...sticker.props, emoji: 'red_heart' } });
  });
  await quiet(page);

  expect(await shareOfDifference(page, [before, await page.screenshot()])).toBeGreaterThan(0.0005);
});
