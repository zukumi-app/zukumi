import { expect, type Locator, type Page } from '@playwright/test';
import { inBoardMenu, openBoardPage, statusLine } from '../board-page.ts';
import { exportPart, holdEnginePartsBack } from '../engine-parts.ts';
import { speak } from '../language.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { dialogOf, insertNotes, insertObjects } from '../support/export.ts';

const sizes = {
  'a wide page': { width: 1280, height: 1000 },
  'a phone': { width: 390, height: 844 },
};

const words = (text: string) => ({
  text: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
});

/** Two frames too large for a page, with a picture. That is as much as the dialog has hints for. */
async function insertLargeFrames(page: Page): Promise<void> {
  const media = crypto.randomUUID();
  const frames = [0, 12_000].map((x, index) => ({
    ...{ id: crypto.randomUUID(), kind: 'frame', texts: words('Halle') },
    props: {
      ...{ x, y: 0, order: `V0000${String(index)}`, position: `V0000${String(index)}` },
      ...{ width: 10_000, height: 8_000, fill: 'none' },
    },
  }));
  const note = {
    ...{ id: crypto.randomUUID(), kind: 'note', texts: words('Holz') },
    props: { x: 100, y: 100, order: 'V00002', format: 'normal', scale: 1, color: 'straw' },
  };
  const image = {
    ...{ id: crypto.randomUUID(), kind: 'image', texts: {} },
    props: {
      ...{ x: 400, y: 100, order: 'V00003', media, natural: { width: 1, height: 1 } },
      ...{ width: 200, height: 200, crop: { x: 0, y: 0, width: 1, height: 1 }, alternative: '' },
    },
  };
  const data =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await insertObjects(page, [...frames, note, image], { [media]: { type: 'image/png', data } });
}

/** Where everything lies that can be pressed. */
const placesIn = (dialog: Locator): Promise<string[]> =>
  dialog.locator('button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      const name = button.getAttribute('value') ?? button.role ?? '';
      return `${name}: ${[x, y, width, height].map(Math.round).join(' ')}`;
    }),
  );

/** With the preview still on its way. */
async function openWaiting(page: Page): Promise<Locator> {
  await (await inBoardMenu(page, 'Export …', { within: 'Export and files' })).click();
  const dialog = dialogOf(page);
  await dialog.getByRole('radio', { name: 'Picture (PNG)' }).click();
  await expect(dialog.getByText('Preparing the preview')).toBeVisible();
  return dialog;
}

/** The failure is on purpose, and the page reports it. */
async function ignoreReports(page: Page): Promise<void> {
  await page.evaluate(() => {
    globalThis.reportError = () => undefined;
  });
}

if (needsServer) {
  for (const [name, size] of Object.entries(sizes)) {
    test(`SVE-05 AK1: with a late preview on ${name} should leave every choice in its place`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const { release } = await holdEnginePartsBack(mira, exportPart);
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Late preview'));
      await insertNotes(page, 'Holz', 'Leim');
      await page.setViewportSize(size);
      const dialog = await openWaiting(page);
      const before = await placesIn(dialog);

      await release();

      await expect(dialog.getByRole('img', { name: 'Preview of the export' })).toBeVisible();
      // As much as there is to say about a picture.
      await expect(dialog.getByText('hard to read')).toBeVisible();
      expect(await placesIn(dialog)).toEqual(before);
    });

    test(`SVE-05 AK1: with a preview that fails on ${name} should leave every choice in its place`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const { spoil } = await holdEnginePartsBack(mira, exportPart);
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'No preview'));
      await insertNotes(page, 'Holz', 'Leim');
      await page.setViewportSize(size);
      const dialog = await openWaiting(page);
      const before = await placesIn(dialog);
      await ignoreReports(page);

      await spoil();

      await expect(dialog.getByRole('alert')).toContainText('The file could not be created.');
      expect(await placesIn(dialog)).toEqual(before);
    });
  }

  test('SVE-05 AK2: with every hint at once in German on a phone should leave every choice in its place', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const mira = await signIn('mira');
    const { release } = await holdEnginePartsBack(mira, exportPart);
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'All hints'));
    await insertLargeFrames(page);
    await expect(statusLine(page, 'Saved')).toBeVisible();
    await mira.route('**/media/**', (route) => route.fulfill({ status: 404 }));
    await page.reload();
    await page.setViewportSize(sizes['a phone']);
    await openWaiting(page);
    await speak(page, 'de');
    const dialog = page.getByRole('dialog', { name: 'Board exportieren' });
    const before = await placesIn(dialog);

    await release();

    // The preview waits a while for the picture.
    await expect(dialog.getByText('Für jeden Rahmen wird eine eigene Datei')).toBeVisible({
      timeout: 20_000,
    });
    await expect(dialog.getByText('schwer zu lesen')).toBeVisible();
    await expect(dialog.getByText('konnte nicht geladen werden')).toBeVisible();
    expect(await placesIn(dialog)).toEqual(before);
  });

  test('SVE-05 AK2: with a download asked for and no preview to come should say so at the button', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const { spoil } = await holdEnginePartsBack(mira, exportPart);
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Asked early'));
    await insertNotes(page, 'Holz');
    await page.setViewportSize(sizes['a phone']);
    const dialog = await openWaiting(page);
    await ignoreReports(page);

    await dialog.getByRole('button', { name: 'Download' }).press('Enter');
    await spoil();

    await expect(dialog.getByRole('alert').last()).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('alert').last()).toContainText('The file could not be created.');
  });
}
