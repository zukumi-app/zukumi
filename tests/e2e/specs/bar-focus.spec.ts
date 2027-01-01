import { expect, type Locator, type Page } from '@playwright/test';
import {
  clickObject,
  expectAt,
  objectOn,
  openWithUsualTools,
  settledCenterOf,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';

const note = (page: Page): Locator => objectOn(page, /^Note, Straw: One/);
const zoomMenu = (page: Page): Locator => page.getByRole('button', { name: /^Zoom \d+%/ });

/** Drags with the space bar held, beginning on the note. */
async function dragWithSpace(page: Page): Promise<void> {
  const { x, y } = await settledCenterOf(note(page));
  await page.mouse.move(x, y);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(x + 90, y - 60, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await expectAt(note(page), x + 90, y - 60);
}

/** Moving the view leaves nothing to undo but the note itself. */
async function expectOnlyViewMoved(page: Page): Promise<void> {
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(note(page)).toHaveCount(0);
}

for (const [name, use] of [
  [
    'a button for the zoom clicked',
    (page: Page) => page.getByRole('button', { name: 'Zoom out', exact: true }).click(),
  ],
  [
    'an entry of the zoom menu clicked',
    async (page: Page) => {
      await zoomMenu(page).click();
      await page.getByRole('menuitem', { name: /^Show everything/ }).click();
      await expect(page.getByRole('menu')).toHaveCount(0);
    },
  ],
  [
    'a tool clicked',
    (page: Page) =>
      page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Select' }).click(),
  ],
  [
    'the present format of the selected note clicked',
    async (page: Page) => {
      await clickObject(page, /^Note, Straw: One/);
      await page
        .getByRole('toolbar', { name: 'Selected objects' })
        .getByRole('group', { name: 'Format' })
        .getByRole('button', { pressed: true })
        .click();
    },
  ],
] as const) {
  test(`ZFL-01 AK2: with ${name} should move the view with the space bar at once`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Space'));
    await writeNotes(page, 'One');
    await page.keyboard.press('Escape');

    await use(page);

    await dragWithSpace(page);
    await expectOnlyViewMoved(page);
  });
}

test('ZFL-12 AK1: with the zoom used by keyboard should keep the focus on its buttons', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Keys'));
  await writeNotes(page, 'One');
  const zoomIn = page.getByRole('button', { name: 'Zoom in', exact: true });

  await zoomIn.focus();
  await page.keyboard.press('Enter');
  await expect(zoomMenu(page)).toHaveText('135%');
  await expect(zoomIn).toBeFocused();

  await zoomMenu(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: /^Zoom in/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(zoomMenu(page)).toBeFocused();
});

test('OBJ-14 AK3: with the zoom clicked should go on writing where the person was', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Go on'));
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('One');

  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await expect(zoomMenu(page)).toHaveText('74%');
  await page.keyboard.type(' more');
  await page.keyboard.press('Escape');

  await expect(objectOn(page, /^Note, Straw: One more/)).toHaveCount(1);
});

test('OBJ-14 AK3, Q-08: with the zoom clicked before the full field has loaded should still go on writing', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
  const held: string[] = [];
  await mira.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    // Only the full field needs the editor.
    if (body.includes('ProseMirror')) {
      held.push(route.request().url());
      await isWanted;
    }
    await route.fulfill({ response, body });
  });
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Early'));
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('One');
  await expect.poll(() => held).not.toEqual([]);

  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(' more');
  letItCome(undefined);
  await expect(page.locator('.ProseMirror')).toBeFocused();
  await page.keyboard.press('Escape');

  await expect(objectOn(page, /^Note, Straw: One more/)).toHaveCount(1);
});
