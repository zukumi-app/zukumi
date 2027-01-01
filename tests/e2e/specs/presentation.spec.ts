import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  drawFrame,
  objectOn,
  openBoardPage,
  outOfReach,
  settledCenterOf,
  tooSmall,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const bar = (page: Page): Locator => page.getByRole('region', { name: 'Presentation' });
const place = (page: Page): Locator => bar(page).getByRole('status');
const slide = (page: Page, title: string): Locator => objectOn(page, `Frame: ${title}`);

/** A slide fills most of the board, while the frames were drawn small. */
async function expectFilledBy(page: Page, title: string): Promise<void> {
  await expect
    .poll(async () => (await slide(page, title).boundingBox())?.height ?? 0)
    .toBeGreaterThan(300);
}

async function prepare(
  mira: BrowserContext,
  baseURL: string | undefined,
  name: string,
  ...others: BrowserContext[]
): Promise<{ board: string; host: Page }> {
  const board = await createBoard(mira, baseURL, name, ...others);
  const host = await openBoardPage(mira, board);
  await writeNotes(host, 'Aside');
  await drawFrame(host, { x: 200, y: 120, title: 'Welcome' });
  await drawFrame(host, { x: 200, y: 420, title: 'Ideas' });
  await host.keyboard.press('Escape');
  return { board, host };
}

async function start(host: Page): Promise<void> {
  await host.getByRole('button', { name: 'Workshop', exact: true }).click();
  await host.getByRole('button', { name: 'Start presentation' }).click();
  await expect(place(host)).toHaveText('Slide 1 of 2: Welcome');
}

if (needsServer) {
  test('WRK-11 AK1: with a presentation started should warn the others and then show the slide', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const { board, host } = await prepare(mira, baseURL, 'Slides', aylin);
    const other = await openBoardPage(aylin, board);
    // Whoever arrives after the start sees the slide at once, without a warning.
    await expect(other.getByRole('button', { name: /2 people here/ })).toBeVisible();

    await start(host);

    await expect(bar(other).getByRole('alert')).toContainText('Mira Sandhoff is presenting.');
    await expect(place(other)).toHaveText('Slide 1 of 2: Welcome', { timeout: 8_000 });
    await expectFilledBy(other, 'Welcome');
    // What the slide covers is not read out either.
    await expect(objectOn(other, 'Note, Straw: Aside')).toHaveCount(0);
    await expectAccessible(other);
  });

  test('WRK-11 AK1: with the board moved should leave and find the way back', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const { board, host } = await prepare(mira, baseURL, 'Back to it', aylin);
    await start(host);
    const other = await openBoardPage(aylin, board);
    await expect(place(other)).toHaveText('Slide 1 of 2: Welcome');
    await expectFilledBy(other, 'Welcome');

    await other.mouse.move(640, 360);
    await other.mouse.wheel(0, 120);
    await expect(place(other)).toHaveCount(0);
    await host.keyboard.press('PageDown');
    await bar(other).getByRole('button', { name: 'Watch' }).click();

    await expect(place(other)).toHaveText('Slide 2 of 2: Ideas');
    await expectFilledBy(other, 'Ideas');
  });

  test('WRK-11 AK3: with a slide shown should let the others write on it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const { board, host } = await prepare(mira, baseURL, 'Write along', aylin);
    await start(host);
    const other = await openBoardPage(aylin, board);
    await expectFilledBy(other, 'Welcome');
    const { x, y } = await settledCenterOf(slide(other, 'Welcome'));

    await other.keyboard.press('n');
    await other.mouse.click(x, y);
    await expect(writingField(other)).toBeFocused();
    await other.keyboard.type('Hello');
    await other.keyboard.press('Escape');

    await expect(objectOn(host, 'Note, Straw: Hello')).toBeVisible();
    await expect(place(other)).toHaveText('Slide 1 of 2: Welcome');
  });

  test('WRK-11 AK4: with the end should bring the view from before back', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const { host } = await prepare(mira, baseURL, 'And back');
    const before = await settledCenterOf(slide(host, 'Ideas'));
    await start(host);
    await expectFilledBy(host, 'Welcome');

    await bar(host).getByRole('button', { name: 'End presentation' }).click();

    await expect(bar(host)).toHaveCount(0);
    await expect
      .poll(async () => {
        const { x, y } = await settledCenterOf(slide(host, 'Ideas'));
        return Math.hypot(x - before.x, y - before.y);
      })
      .toBeLessThan(2);
  });

  for (const [forward, back] of [
    ['ArrowRight', 'ArrowLeft'],
    ['PageDown', 'PageUp'],
    ['Space', 'ArrowLeft'],
  ] as const) {
    test(`WRK-11 AK5: with ${forward} and ${back} should turn the pages`, async ({
      signIn,
      baseURL,
    }) => {
      const { host } = await prepare(await signIn('mira'), baseURL, 'Keys');
      await start(host);

      await host.keyboard.press(forward);
      await expect(place(host)).toHaveText('Slide 2 of 2: Ideas');
      await expectFilledBy(host, 'Ideas');
      await host.keyboard.press(back);

      await expect(place(host)).toHaveText('Slide 1 of 2: Welcome');
    });
  }

  test('WRK-11 AK5: with somebody presenting should let others go on only after taking over', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const { board, host } = await prepare(mira, baseURL, 'Handed over', aylin);
    const other = await openBoardPage(aylin, board);
    await expect(slide(other, 'Ideas')).toBeVisible();
    await start(other);
    await expect(place(host)).toHaveText('Slide 1 of 2: Welcome', { timeout: 8_000 });
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await expect(host.getByRole('button', { name: 'End presentation' })).toHaveCount(0);

    await host.getByRole('button', { name: 'Take over presentation' }).click();

    await expect(other.getByText('Mira Sandhoff has taken over the presentation.')).toBeVisible();
    await expect(bar(other).getByRole('button', { name: 'Next slide' })).toHaveCount(0);
    await bar(host).getByRole('button', { name: 'Next slide' }).click();
    await expect(place(other)).toHaveText('Slide 2 of 2: Ideas');
  });

  test('WRK-11 AK5: with escape should end the presentation', async ({ signIn, baseURL }) => {
    const { host } = await prepare(await signIn('mira'), baseURL, 'Escape');
    await start(host);

    await host.keyboard.press('Escape');

    await expect(bar(host)).toHaveCount(0);
  });

  test('WRK-11 AK5: with escape on the full screen should only leave the full screen', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const { board, host } = await prepare(mira, baseURL, 'Go on', aylin);
    await start(host);
    const other = await openBoardPage(aylin, board);
    await expect(place(other)).toHaveText('Slide 1 of 2: Welcome');
    await bar(host).getByRole('button', { name: 'Full screen' }).click();
    await expect(host.getByRole('banner')).toBeHidden();

    await host.keyboard.press('Escape');

    await expect(host.getByRole('banner')).toBeVisible();
    await expect(place(host)).toHaveText('Slide 1 of 2: Welcome');
    await expect(place(other)).toHaveText('Slide 1 of 2: Welcome');
  });

  test('WRK-11 AK5: with the full screen should hide everything but the slide and turn by swiping', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await prepare(await signIn('mira'), baseURL, 'Full screen');
    await start(host);

    await bar(host).getByRole('button', { name: 'Full screen' }).click();
    await expect(host.getByRole('banner')).toBeHidden();
    await expect(host.getByRole('toolbar', { name: 'Tools' })).toBeHidden();
    await expectFilledBy(host, 'Welcome');
    await expectAccessible(host);
    await host.mouse.move(700, 400);
    await host.mouse.down();
    await host.mouse.move(500, 405, { steps: 3 });
    await host.mouse.up();

    await expect(place(host)).toHaveText('Slide 2 of 2');
    await bar(host).getByRole('button', { name: 'Leave full screen' }).click();
    await expect(host.getByRole('banner')).toBeVisible();
    await expect(place(host)).toHaveText('Slide 2 of 2: Ideas');
  });

  test('WRK-11 AK2: with notes prepared should show them to nobody else', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const { board, host } = await prepare(mira, baseURL, 'Prepared talk', aylin);
    const field = (page: Page): Locator =>
      page.getByRole('textbox', { name: 'Notes for this slide' });
    const openNotes = async (page: Page): Promise<void> => {
      await page.getByRole('button', { name: 'Workshop', exact: true }).click();
      await page.getByRole('button', { name: 'Speaker notes' }).click();
    };
    await openNotes(host);
    const saved = host.waitForResponse(
      (response) =>
        response.url().includes('/presenter-notes/') && response.request().method() === 'PUT',
    );
    await field(host).fill('Greet everybody');
    expect((await saved).status()).toBe(204);
    await expectAccessible(host);

    // A second window of the same person, and somebody who could present as well.
    const second = await mira.newPage();
    await second.goto(`/boards/${board}?notes`);
    const other = await openBoardPage(aylin, board);
    await openNotes(other);

    await expect(field(second)).toHaveValue('Greet everybody');
    await expect(field(other)).toBeEditable();
    await expect(field(other)).toHaveValue('');
  });

  test('WRK-11 AK2: with a slide deleted before its notes were saved should still offer them', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await prepare(await signIn('mira'), baseURL, 'Prepared talk');
    await host.route('**/presenter-notes/**', (route) =>
      route.request().method() === 'PUT' ? route.abort() : route.continue(),
    );
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('button', { name: 'Speaker notes' }).click();
    await expect(host.getByText('Slide 1 of 2: Welcome')).toBeVisible();
    await host.getByRole('textbox', { name: 'Notes for this slide' }).fill('Greet everybody');
    // The key deletes what is selected, and the focus alone selects nothing.
    await slide(host, 'Welcome').focus();
    await host.keyboard.press('Space');
    await expect(host.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();

    await host.keyboard.press('Delete');

    await expect(host.getByRole('status').getByText('This slide has been deleted.')).toBeVisible();
    const kept = host.getByRole('textbox', { name: 'This slide has been deleted.' });
    await expect(kept).toHaveValue('Greet everybody');
    await expect(kept).not.toBeEditable();
    await expectAccessible(host);
    await host.getByRole('button', { name: 'Next slide' }).click();
    await expect(host.getByText('Slide 1 of 1: Ideas')).toBeVisible();
  });

  test('WRK-11 AK1: with a phone should offer watching and staying side by side', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const { board, host } = await prepare(mira, baseURL, 'Side by side', aylin);
    const other = await openBoardPage(aylin, board);
    // Whoever arrives after the start watches at once and is not asked.
    await expect(other.getByRole('button', { name: /2 people here/ })).toBeVisible();
    await other.setViewportSize({ width: 390, height: 844 });

    await start(host);

    const [watch, stay] = await Promise.all(
      ['Watch', 'Stay here'].map((name) =>
        bar(other).getByRole('button', { name, exact: true }).boundingBox(),
      ),
    );
    expect(watch?.y).toBeDefined();
    expect(stay?.y).toBe(watch?.y);
  });

  test('WRK-11 AK1: with 390 pixels and German should keep everything within reach', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin', 'de-DE')]);
    const { board, host } = await prepare(mira, baseURL, 'Narrow', aylin);
    await start(host);
    const other = await aylin.newPage();
    await other.setViewportSize({ width: 390, height: 844 });

    await other.goto(`/boards/${board}`);

    const narrow = other.getByRole('region', { name: 'Präsentation' });
    await expect(narrow.getByRole('status')).toHaveText('Folie 1 von 2: Welcome');
    await expect(narrow.getByRole('button', { name: 'Nicht mehr zusehen' })).toBeVisible();
    expect(await overflow(other)).toBe(0);
    expect(await outOfReach(narrow)).toEqual([]);
    expect(await tooSmall(other, 24)).toEqual([]);
    await expectAccessible(other);
  });

  test('BAR-06 AK3: with 400 % zoom should turn the pages and end the presentation', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await prepare(await signIn('mira'), baseURL, 'Enlarged');
    // What a page 1280 px wide has left when the browser enlarges it.
    await host.setViewportSize({ width: 320, height: 256 });

    await start(host);

    await expect(bar(host)).toBeInViewport({ ratio: 1 });
    expect(await outOfReach(bar(host))).toEqual([]);
    expect(await overflow(host)).toBe(0);
    await bar(host).getByRole('button', { name: 'Next slide' }).click();
    await expect(place(host)).toHaveText('Slide 2 of 2: Ideas');
    await bar(host).getByRole('button', { name: 'End presentation' }).click();
    await expect(bar(host)).toHaveCount(0);
  });
}
