import { expect, type Page } from '@playwright/test';
import {
  centerOf,
  clickObject,
  objectOn,
  openBoardPage,
  openWithUsualTools,
  showBoard,
  writeNotes,
} from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { objectsIn } from '../answers.ts';

const closesItself = ['Change shape', 'Text size', 'Text colour'];

/** Chooses a value for the selected object. */
async function choose(
  page: Page,
  [property, group, value]: readonly [property: string, group: string, value: string],
): Promise<void> {
  await page
    .getByRole('toolbar', { name: 'Selected objects' })
    .getByRole('button', { name: property })
    .click();
  const values = page.getByRole('group', { name: group });
  await values.getByRole('button', { name: value, exact: true }).click();
  // Those with a single choice are gone at once. Then the key would end the selection.
  if (!closesItself.includes(group)) await page.keyboard.press('Escape');
  await expect(values).toHaveCount(0);
}

if (needsServer) {
  test('OBJ-03 AK1: with line, opacity and text position chosen should keep them on the shape', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Shapes');
    const page = await mira.newPage();
    // Otherwise the shapes of other tests would take on what is chosen here.
    await ownPreferences(page, { level: 'advanced' });
    await showBoard(page, board);
    await page.getByRole('button', { name: 'Shape', exact: true }).click();
    // The panel with the shapes lies over the middle of the board until one is chosen.
    await page
      .getByRole('group', { name: 'All shapes' })
      .getByRole('button', { name: 'Rectangle', exact: true })
      .click();
    await page.mouse.click(700, 400);
    await page.keyboard.press('Escape');

    for (const choice of [
      ['Change shape', 'Change shape', 'Star'],
      ['Fill', 'Fill', 'Sky'],
      ['Fill', 'Opacity', '50%'],
      ['Outline', 'Outline', 'Brick'],
      ['Outline', 'Line width', '4 px'],
      ['Outline', 'Line style', 'Dashed'],
      ['Text size', 'Text size', '32'],
      ['Text colour', 'Text colour', 'Blue'],
      ['Text alignment', 'Horizontal', 'Left'],
      ['Text alignment', 'Vertical', 'Top'],
    ] as const)
      await choose(page, choice);

    await expect
      .poll(async () => {
        const document = await mira.request.get(`/api/boards/${board}/document`);
        const objects = await objectsIn(document);
        return objects.map(({ props }) => props);
      })
      .toEqual([
        expect.objectContaining({
          variant: 'star',
          fill: 'sky',
          opacity: 0.5,
          stroke: 'brick',
          strokeWidth: 4,
          strokeStyle: 'dashed',
          fontSize: 32,
          textColor: 'blue',
          align: 'start',
          verticalAlign: 'top',
        }),
      ]);
  });

  test('PER-03 AK3: with the simple level should offer the basic options, and others as long as they are in use', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Options');
    const advanced = await openWithUsualTools(mira, board, 'advanced');
    await writeNotes(advanced, 'One');
    await advanced.keyboard.press('o');
    await advanced.mouse.click(300, 250);
    await advanced.keyboard.type('Two');
    await advanced.keyboard.press('Escape');
    const simple = await openWithUsualTools(mira, board);
    const barOn = (page: Page) => page.getByRole('toolbar', { name: 'Selected objects' });
    const opacity = (page: Page) => page.getByRole('group', { name: 'Opacity' });
    const fill = (page: Page) => barOn(page).getByRole('button', { name: 'Fill', exact: true });
    await clickObject(simple, 'Ellipse: Two');
    await expect(fill(simple)).toBeVisible();
    await expect(barOn(simple).getByRole('button', { name: 'Text alignment' })).toHaveCount(0);
    await fill(simple).click();
    await expect(simple.getByRole('dialog').getByRole('button', { name: 'Mint' })).toBeVisible();
    await expect(opacity(simple)).toHaveCount(0);

    await advanced.bringToFront();
    await fill(advanced).click();
    await opacity(advanced).getByRole('button', { name: '50%' }).click();

    await simple.bringToFront();
    const half = opacity(simple).getByRole('button', { name: '50%' });
    await expect(half).toHaveAttribute('aria-pressed', 'true');
    await opacity(simple).getByRole('button', { name: '100%' }).click();
    await expect(half).toHaveAttribute('aria-pressed', 'false');
  });

  test('ZFL-12 AK1: with R and O pressed should choose the shape and keep it on the button', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    // Other tests choose colours for the same account at the same time.
    await ownPreferences(page, { toolDefaults: { shape: { fill: 'white' } } });
    await showBoard(page, await createBoard(mira, baseURL, 'Shapes by key'));
    await writeNotes(page, 'One');
    const shape = page.getByRole('button', { name: 'Shape', exact: true });

    await page.keyboard.press('o');
    await expect(shape).toHaveAttribute('aria-pressed', 'true');
    await expect(shape).toHaveAccessibleDescription('Ellipse, White');

    // Held for longer, as on a crowded machine, the key means something else.
    await expect(async () => {
      await page.keyboard.press('r');
      await expect(shape).toHaveAccessibleDescription('Rectangle, White', { timeout: 1000 });
    }).toPass();
  });

  test('ZFL-02: with the zoom menu should show everything and go back to 100 %', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Zoom'));
    await writeNotes(page, 'One');
    await page.getByRole('button', { name: 'Zoom in' }).click();
    const menu = page.getByRole('button', { name: /^Zoom 135%/ });
    await expect(menu).toBeVisible();

    await menu.click();
    await page.getByRole('menuitem', { name: '100%' }).click();

    await expect(page.getByRole('button', { name: /^Zoom 100%/ })).toBeVisible();
  });

  test('ZFL-01 AK5: with "Mouse wheel zooms" switched should change what the wheel does at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { wheel: 'pan' });
    await showBoard(page, await createBoard(mira, baseURL, 'Wheel'));
    await writeNotes(page, 'One');
    const note = objectOn(page, 'Note, Straw: One');
    const zoom = page.getByRole('button', { name: /^Zoom \d+%/ });
    const { y } = await centerOf(note);
    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, 100);
    await expect.poll(async () => (await centerOf(note)).y).toBeCloseTo(y - 100, 0);
    await expect(zoom).toHaveAccessibleName(/^Zoom 100%/);

    await zoom.click();
    await page.getByRole('menuitemcheckbox', { name: /Mouse wheel zooms/ }).click();
    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, -200);

    await expect(zoom).not.toHaveAccessibleName(/^Zoom 100%/);
  });

  test('PER-05 AK2: with "Mouse wheel zooms" chosen should zoom without a key, also next time', async ({
    signIn,
    baseURL,
  }) => {
    // The setting belongs to the account, so a person is used that no other board test needs.
    const emil = await signIn('emil');
    const page = await openBoardPage(emil, await createBoard(emil, baseURL, 'Wheel'));
    await writeNotes(page, 'One');
    await page.getByRole('button', { name: /^Zoom 100%/ }).click();
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/me/preferences') && response.request().method() === 'PATCH',
    );
    await page.getByRole('menuitemcheckbox', { name: /Mouse wheel zooms/ }).click();
    await saved;
    await page.reload();
    await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();

    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, -200);

    await expect(page.getByRole('button', { name: /^Zoom 100%/ })).toHaveCount(0);
    await emil.request.patch('/api/me/preferences', {
      data: { wheel: 'pan' },
      headers: { origin: baseURL ?? '' },
    });
  });
}
