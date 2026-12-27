import { expect, type Page } from '@playwright/test';
import type * as picturesModule from '../../../apps/web/app/media/browser-pictures.ts';
import { testWithModule } from '../module-page.ts';

declare const tested: typeof picturesModule;

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const mira = id(1);
const board = id(2);

const test = testWithModule('app/media/browser-pictures.ts');

async function put(page: Page, ...numbers: number[]): Promise<void> {
  await page.evaluate(
    async ([person, place, pictures]) => {
      const opened = await tested.openBrowserPictures(person, place);
      Object.assign(globalThis, { storage: opened });
      for (const [index, media] of pictures.entries()) {
        await opened.save({
          media,
          blob: new Blob([media], { type: 'image/png' }),
          size: { width: 1, height: 1 },
          target: { type: 'replace', object: media },
          addedAt: index,
        });
      }
    },
    [mira, board, numbers.map(id)] as const,
  );
}

/** Everything a page has been offered so far, and whether more can come. */
interface Offered {
  readonly found: string[];
  isLoaded: boolean;
}
declare const offered: Offered;
declare const storage: Awaited<ReturnType<typeof picturesModule.openBrowserPictures>>;

/** Starts loading and collects what arrives, now or later. */
async function collect(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(
    async ([person, place]) => {
      const collected: Offered = { found: [], isLoaded: false };
      const opened = await tested.openBrowserPictures(person, place);
      Object.assign(globalThis, { offered: collected, storage: opened });
      const loading = opened.load(({ media, blob }) => {
        void blob.text().then((content) => {
          if (content === media) collected.found.push(media);
        });
      });
      void loading.then(() => {
        collected.isLoaded = true;
      });
    },
    [mira, board] as const,
  );
  return () => page.evaluate(() => offered.found);
}

/** Until then a page has not yet seen that another one takes care of the pictures. */
async function waitsFor(page: Page, count: number): Promise<void> {
  await expect
    .poll(() => page.evaluate(async () => (await navigator.locks.query()).pending?.length))
    .toBe(count);
}

test('OBJ-07 AK1: with the page reloaded should find the waiting pictures with their content', async ({
  openPage,
}) => {
  const page = await openPage();
  await put(page, 11, 12);

  await page.reload();
  const found = await collect(page);

  await expect.poll(async () => (await found()).toSorted()).toEqual([id(11), id(12)]);
});

test('OBJ-07 AK1: with the other tab closed should take over its pictures', async ({
  openPage,
}) => {
  const other = await openPage();
  await put(other, 11);
  const found = await collect(await openPage());
  expect(await found()).toEqual([]);

  await other.close();

  await expect.poll(found).toEqual([id(11)]);
});

test('OBJ-07 AK1: with a picture finished by the other tab should not send it again and lose none of the rest', async ({
  openPage,
}) => {
  const other = await openPage();
  await put(other, 11, 12);
  const page = await openPage();
  const found = await collect(page);
  await waitsFor(page, 2);

  await other.evaluate((media) => storage.remove(media), id(11));
  await waitsFor(page, 1);
  await other.close();

  await expect.poll(() => page.evaluate(() => offered.isLoaded)).toBe(true);
  await expect.poll(found).toEqual([id(12)]);
});

test('OBJ-07 AK1: with the board left while another tab has the picture should find it on the next visit', async ({
  openPage,
}) => {
  const other = await openPage();
  await put(other, 11);
  const page = await openPage();
  await collect(page);
  await waitsFor(page, 1);

  await page.evaluate(() => {
    storage.close();
  });
  await other.close();
  const found = await collect(page);

  await expect.poll(found).toEqual([id(11)]);
});

test('OBJ-07: with a picture in the care of another tab should know about it until it is finished', async ({
  openPage,
}) => {
  const other = await openPage();
  await put(other, 11);
  const page = await openPage();
  await collect(page);
  const isKept = () => page.evaluate((media) => storage.has(media), id(11));
  expect(await isKept()).toBe(true);

  await other.evaluate((media) => storage.remove(media), id(11));

  expect(await isKept()).toBe(false);
});

test('OBJ-07: with objects refused for a lost picture should know them after a reload, and bring back no finished picture', async ({
  openPage,
}) => {
  const page = await openPage();
  await put(page, 11, 12);
  await page.evaluate(
    async ([lost, finished]) => {
      const refused = [{ type: 'replace' as const, object: 'copy' }];
      await storage.remember(lost, refused);
      await storage.remove(finished);
      await storage.remember(finished, refused);
    },
    [id(11), id(12)] as const,
  );

  await page.reload();
  const loaded = await page.evaluate(
    async ([person, place]) => {
      const found: unknown[] = [];
      const opened = await tested.openBrowserPictures(person, place);
      await opened.load(({ media, refused, blob }) => {
        found.push({ media, refused, size: blob.size });
      });
      return found;
    },
    [mira, board] as const,
  );

  expect(loaded).toEqual([
    { media: id(11), refused: [{ type: 'replace', object: 'copy' }], size: id(11).length },
  ]);
});

test('with a person signed out should keep nothing of them', async ({ openPage }) => {
  const page = await openPage();
  await put(page, 11);

  const count = await page.evaluate(async (person) => {
    await tested.forgetPictures(person);
    return tested.countPictures(person);
  }, mira);

  expect(count).toBe(0);
});
