import { readFile } from 'node:fs/promises';
import { expect, type Locator, type Page } from '@playwright/test';
import {
  inBoardMenu,
  networkOf,
  objectOn,
  openBoardPage,
  showBoard,
  writeNotes,
  settledCenterOf,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { inkOn } from '../pixels.ts';
import { createBoard, test } from '../real-server.ts';

const picture = (page: Page): Locator => objectOn(page, /^Image/);
const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });

/** An invented picture, made in the browser. */
function drawnFile(
  page: Page,
  { color = '#b5412b', width = 300, height = 200, corner = 0 } = {},
): Promise<{ name: string; bytes: number[] }> {
  return page.evaluate(
    async (look) => {
      const canvas = new OffscreenCanvas(look.width, look.height);
      const context = canvas.getContext('2d');
      if (context !== null) {
        context.fillStyle = look.color;
        context.roundRect(0, 0, look.width, look.height, look.corner);
        context.fill();
      }
      const blob = await canvas.convertToBlob();
      return { name: 'ladder.png', bytes: [...new Uint8Array(await blob.arrayBuffer())] };
    },
    { color, width, height, corner },
  );
}

async function choosePicture(page: Page, look?: Parameters<typeof drawnFile>[1]): Promise<void> {
  const { name, bytes } = await drawnFile(page, look);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  const file = { name, mimeType: 'image/png', buffer: Buffer.from(bytes) };
  await (await chooser).setFiles(file);
}

/** Hands over a file as the clipboard or another window would. */
async function bringFile(page: Page, type: 'paste' | 'drop', x = 0, y = 0): Promise<void> {
  const { name, bytes } = await drawnFile(page);
  await page.evaluate(
    ([kind, file, content, clientX, clientY]) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(content)], file, { type: 'image/png' }));
      const common = { bubbles: true, cancelable: true };
      const target = document.querySelector('[data-area=canvas] [role=application]');
      const event = new MouseEvent(kind, { ...common, clientX, clientY });
      const property = kind === 'paste' ? 'clipboardData' : 'dataTransfer';
      // Not every browser takes the data when the event is created.
      Object.defineProperty(event, property, { value: data });
      target?.dispatchEvent(event);
    },
    [type, name, bytes, x, y] as const,
  );
}

test('OBJ-07 AK1: with a file chosen should show the picture to everybody', async ({
  signIn,
  baseURL,
}) => {
  const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
  const board = await createBoard(mira, baseURL, 'Picture', jonas);
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'One');
  const other = await openBoardPage(jonas, board);

  await choosePicture(page);

  await expect(picture(page)).toBeVisible();
  await expect(picture(other)).toBeVisible();
});

/** A plain area of 60 by 40 pixels, made for this test. */
const invented = {
  gif: 'R0lGODlhPAAoAIAAAExpcbVBKyH5BAUAAAAALAAAAAA8ACgAAAIyjI+py+0Po5y02ouz3rz7D4biSJbmiabqyrbuC8fyTNf2jef6zvf+DwwKh8Si8YjUFQAAOw==',
  avif: 'AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAACUAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAADwAAAAoAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAAtbWRhdBIACgk4FXudpAQ0GkAyFhrCYuTgABQAAJe/PZDO71CTVLAChXg=',
};

for (const [format, content] of Object.entries(invented)) {
  test(`OBJ-07 AK5: with a file in the format ${format} should put it on the board and draw it`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Formats'));
    await writeNotes(page, 'One');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.getByRole('button', { name: 'Image', exact: true }).click();

    await (
      await chooser
    ).setFiles({
      name: `ladder.${format}`,
      mimeType: `image/${format}`,
      buffer: Buffer.from(content, 'base64'),
    });

    await expect(picture(page)).toBeVisible();
    await expect(page.getByRole('banner').getByText('Saved', { exact: true })).toBeVisible();
    // The area is brick red, a place without its picture is grey.
    await expect.poll(async () => (await inkOn(picture(page))).colour).toBeGreaterThan(100);
  });
}

test('OBJ-07 AK1: with a file dropped should lie under the pointer', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Dropped picture'));
  await writeNotes(page, 'One');

  await bringFile(page, 'drop', 260, 260);

  await expect(picture(page)).toBeVisible();
  const box = await picture(page).boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 0) / 2).toBeCloseTo(260, -1);
});

test('OBJ-07 AK1: with a picture pasted should add it', async ({ signIn, baseURL }) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Pasted picture'));
  await writeNotes(page, 'One');

  await bringFile(page, 'paste');

  await expect(picture(page)).toBeVisible();
});

for (const [kind, look, type] of [
  ['opaque', {}, 'jpeg'],
  ['translucent', { color: '#b5412b80' }, 'png'],
  // As large as a screenshot. Its corners are the only thing that anything shines through.
  ['round at the corners', { width: 2880, height: 1800, corner: 12 }, 'png'],
] as const) {
  test(`SVE-05 AK1: with a picture that is ${kind} should put it into the drawing as ${type}`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Exported picture'));
    await writeNotes(page, 'One');
    await choosePicture(page, look);
    await expect(picture(page)).toBeVisible();
    await (await inBoardMenu(page, 'Export …', { within: 'Export and files' })).click();
    const dialog = page.getByRole('dialog', { name: 'Export board' });
    await expect(dialog.getByRole('img', { name: 'Preview of the export' })).toBeVisible();
    await dialog.getByRole('radio', { name: 'Drawing (SVG)' }).click();
    const saving = page.waitForEvent('download');

    await dialog.getByRole('button', { name: 'Download' }).click();

    const svg = await readFile(await (await saving).path(), 'utf8');
    expect(svg).toMatch(new RegExp(`<image [^>]*href="data:image/${type};base64,`));
  });
}

test('BAR-05 AK1: with a picture on its way should say so in a place that screen readers already know', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Announced'));
  await writeNotes(page, 'One');
  const network = await networkOf(page);
  await page.route('**/media/**', (route) => route.abort());
  network.cut();
  // Takes no room as long as no picture is on its way.
  await page.locator('.sr-only > [role=status]').evaluate((place) => {
    place.dataset['known'] = '';
  });

  await choosePicture(page);

  await expect(page.locator('[data-known]')).toHaveText('1 image is waiting for the connection');
});

test('OBJ-07 AK1: with the server out of reach should keep the picture and send it after a reload', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Waiting picture');
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'One');
  const network = await networkOf(page);
  await page.route('**/media/**', (route) => route.abort());
  network.cut();

  await choosePicture(page);
  await expect(page.getByText('1 image is waiting for the connection')).toBeVisible();
  await page.unroute('**/media/**');
  network.restore();
  await showBoard(page, board);

  await expect(picture(page)).toBeVisible();
});

test('OBJ-07 AK1: with a picture the server has lost should send it again instead of losing it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Lost picture');
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'One');
  let uploads = 0;
  // Confirms the first one without keeping it.
  await page.route('**/media/**', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT') uploads += 1;
    if (request.method() !== 'PUT' || uploads > 1) return route.continue();
    const id = new URL(request.url()).pathname.split('/').at(-1);
    return route.fulfill({ status: 201, json: { id, width: 300, height: 200 } });
  });

  await choosePicture(page);
  await expect.poll(() => uploads).toBe(2);
  await showBoard(page, board);

  await expect(picture(page)).toBeVisible();
});

test('OBJ-07 AK1: with a board that is full should say so and let the person decide', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Full'));
  await writeNotes(page, 'One');
  const requestId = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
  const problem = { type: 'about:blank', status: 507, code: 'quota_exceeded', requestId };
  await page.route('**/media/**', (route) => route.fulfill({ status: 507, json: problem }));

  await choosePicture(page);
  await expect(page.getByText('This board has no room left for images.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Discard' }).click();

  await expect(page.getByText('1 image was not uploaded.')).toHaveCount(0);
  await expect(picture(page)).toHaveCount(0);
});

test('OBJ-07 AK3: with no words for the picture should ask for them until they are there', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Words'));
  await writeNotes(page, 'One');
  await page.keyboard.press('Escape');
  await bringFile(page, 'paste');
  await expect(picture(page)).toBeVisible();
  await picture(page).click({ force: true });

  await bar(page).getByRole('button', { name: 'Add alternative text' }).click();
  await page.getByRole('textbox', { name: 'Alternative text' }).fill('A red ladder');
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(bar(page).getByRole('button', { name: 'Alternative text' })).toBeVisible();
  await expect(objectOn(page, /A red ladder/)).toBeVisible();
});

test('OBJ-07 AK2: with a double click on a picture should offer to crop it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Double click'));
  await writeNotes(page, 'One');
  await page.keyboard.press('Escape');
  await bringFile(page, 'paste');
  await expect(picture(page)).toBeVisible();
  const { x, y } = await settledCenterOf(picture(page));

  await page.mouse.dblclick(x, y);

  await expect(page.getByRole('dialog', { name: 'Crop image' })).toBeVisible();
});

test('OBJ-07 AK2: with numbers for the sides should crop the picture without dragging', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Crop'));
  await writeNotes(page, 'One');
  await page.keyboard.press('Escape');
  await bringFile(page, 'paste');
  await expect(picture(page)).toBeVisible();
  await picture(page).click({ force: true });
  const before = await picture(page).boundingBox();

  await bar(page).getByRole('button', { name: 'Crop image' }).click();
  await page.getByRole('spinbutton', { name: 'Left' }).fill('50');
  await expectAccessible(page, true);
  await page.getByRole('button', { name: 'Crop image' }).click();

  await expect
    .poll(async () => (await picture(page).boundingBox())?.width ?? 0)
    .toBeCloseTo((before?.width ?? 0) / 2, -1);
});

test('OBJ-07 AK2, BAR-07 AK1: with a touch screen should offer large handles to crop, and only the corners in a small rest', async ({
  signIn,
  baseURL,
  browser,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Crop by finger');
  const desktop = await openBoardPage(mira, board);
  await writeNotes(desktop, 'One');
  await desktop.keyboard.press('Escape');
  await bringFile(desktop, 'paste');
  await expect(picture(desktop)).toBeVisible();
  const tablet = await browser.newContext({
    baseURL: baseURL ?? '',
    hasTouch: true,
    locale: 'en-GB',
    storageState: await mira.storageState(),
    viewport: { width: 1280, height: 800 },
  });
  const page = await openBoardPage(tablet, board);
  const { x, y } = await settledCenterOf(picture(page));
  await page.mouse.dblclick(x, y);
  const dialog = page.getByRole('dialog', { name: 'Crop image' });
  const canvas = dialog.locator('canvas');
  await expect.poll(async () => (await canvas.boundingBox())?.height).toBe(200);
  const grips = dialog.locator('.grip').filter({ visible: true });
  await expect(grips).toHaveCount(8);
  const box = await canvas.boundingBox();
  const right = (box?.x ?? 0) + (box?.width ?? 0);
  const middle = (box?.y ?? 0) + (box?.height ?? 0) / 2;

  await page.mouse.move(right - 18, middle);
  await page.mouse.down();
  await page.mouse.move(right - 60, middle, { steps: 2 });
  await page.mouse.up();

  await expect(dialog.getByRole('spinbutton', { name: 'Right' })).toHaveValue('20');
  await dialog.getByRole('spinbutton', { name: 'Left' }).fill('60');
  await expect(grips).toHaveCount(6);
  await dialog.getByRole('spinbutton', { name: 'Top' }).fill('70');
  await expect(grips).toHaveCount(4);
  await tablet.close();
});
