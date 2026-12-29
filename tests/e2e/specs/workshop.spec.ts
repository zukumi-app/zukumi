import { expect, type BrowserContext } from '@playwright/test';
import { leaveFirstNote, openBoardPage, tooSmall } from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { strip, menuButton, put, patch, boxOf } from '../support/workshop.ts';

if (needsServer) {
  test('WRK-01: with the button clicked before its menu has loaded should open it once it is there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    let release = (): void => undefined;
    const isReleased = new Promise<void>((resolve) => {
      release = resolve;
    });
    await mira.route('**/_nuxt/*.js', async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      // Only the menu ends a workshop.
      if (body.includes('workshop.finish')) await isReleased;
      await route.fulfill({ response, body });
    });
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Early click'));
    await menuButton(page).click();

    release();

    await expect(page.getByRole('button', { name: 'Start timer' })).toBeVisible();
  });

  test('WRK-03 AK1: with the menu open should show the four actions first and need no scrolling', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'At a glance'));
    await page.setViewportSize({ width: 1280, height: 720 });

    await menuButton(page).click();

    const menu = page.getByRole('dialog').filter({ hasText: 'Facilitator' });
    const actions = ['Start timer', 'Start vote', 'Start Incognito', 'Start presentation'];
    for (const [index, action] of actions.entries()) {
      await expect(menu.getByRole('button').nth(index)).toHaveText(action);
    }
    const room = await menu
      .locator('> div')
      .first()
      .evaluate((content) => content.scrollHeight - content.clientHeight);
    expect(room).toBe(0);
  });

  test('WRK-03 AK1: with the way back chosen should return to the action it came from', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Way back'));
    await menuButton(page).click();
    await page.getByRole('button', { name: 'Start vote' }).click();
    await expect(page.getByRole('heading', { name: 'Vote' })).toBeVisible();

    await page.getByRole('button', { name: 'Back to the workshop' }).click();

    await expect(page.getByRole('button', { name: 'Start vote' })).toBeFocused();
  });

  test('with the timer removed should leave the board to the notes', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Remove');
    await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(mira, board);
    await strip(page).getByRole('button', { name: 'End', exact: true }).click();

    await strip(page).getByRole('button', { name: 'Remove timer' }).click();

    await expect(strip(page)).toHaveCount(0);
  });

  test('WRK-02 AK1: with a brief saved should show it above the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Brief'));
    await menuButton(page).click();
    await page.getByRole('textbox', { name: 'Instructions' }).fill('Collect ideas for the yard');

    await page.getByRole('button', { name: 'Save', exact: true }).click();

    await expect(strip(page).getByText('Collect ideas for the yard')).toBeVisible();
  });

  test('WRK-02 AK1: with the menu closed before the brief is saved should still have it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Half a brief'));
    const brief = page.getByRole('textbox', { name: 'Instructions' });
    await menuButton(page).click();
    await brief.fill('Collect ideas');
    await page.keyboard.press('Escape');
    await expect(brief).toHaveCount(0);

    await menuButton(page).click();

    await expect(brief).toHaveValue('Collect ideas');
    await expect(strip(page)).toHaveCount(0);
  });

  test('WRK-02 AK1: with the brief typed back to what is saved should show what somebody else writes', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Typed back');
    await patch(mira, baseURL, board, { brief: 'Collect ideas' });
    const page = await openBoardPage(mira, board);
    const brief = page.getByRole('textbox', { name: 'Instructions' });
    await menuButton(page).click();
    await brief.pressSequentially('!');
    await brief.press('Backspace');
    await expect(brief).toHaveValue('Collect ideas');

    await patch(mira, baseURL, board, { brief: 'Sort ideas' });

    await expect(brief).toHaveValue('Sort ideas');
  });

  test('WRK-02 AK1: with more typed while the brief is being saved should keep it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Go on typing');
    const page = await openBoardPage(mira, board);
    const { promise: isAllowed, resolve: allow } = Promise.withResolvers<undefined>();
    await page.route(`**/api/boards/${board}/workshop`, async (route) => {
      if (route.request().method() === 'PATCH') await isAllowed;
      await route.continue();
    });
    const brief = page.getByRole('textbox', { name: 'Instructions' });
    await menuButton(page).click();
    await brief.fill('Collect ideas');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await brief.focus();
    await brief.evaluate((field: HTMLInputElement) => {
      field.setSelectionRange(field.value.length, field.value.length);
    });
    await page.keyboard.type(' for the yard');

    allow(undefined);

    await expect(strip(page).getByText('Collect ideas', { exact: true })).toBeVisible();
    await expect(brief).toHaveValue('Collect ideas for the yard');
  });

  for (const { shown, setUp, control } of [
    {
      shown: 'only a brief',
      setUp: (...board: [BrowserContext, string | undefined, string]) =>
        patch(...board, { brief: 'Collect ideas' }),
      control: 'Select',
    },
    {
      shown: 'a running timer',
      setUp: (...[context, origin, id]: [BrowserContext, string | undefined, string]) =>
        put(context, { baseURL: origin, board: id }, 'timer', { durationMs: 300_000 }),
      control: 'Pause',
    },
  ]) {
    test(`BAR-04 AK2: with ${shown} above the board should reach the next control with F6`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Next area');
      await setUp(mira, baseURL, board);
      const page = await openBoardPage(mira, board);
      await expect(strip(page)).toBeVisible();
      await leaveFirstNote(page);

      await page.keyboard.press('F6');

      await expect(page.getByRole('button', { name: control, exact: true })).toBeFocused();
    });
  }

  test('with the workshop finished should take everything away', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Finish');
    await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(mira, board);
    await menuButton(page).click();
    await page.getByRole('button', { name: 'Finish workshop' }).click();
    const dialog = page.getByRole('dialog', { name: 'Finish workshop' });

    await dialog.getByRole('button', { name: 'Finish workshop' }).click();

    await expect(strip(page)).toHaveCount(0);
  });

  for (const width of [1440, 390]) {
    test(`WRK-02 AK1: with only a brief at ${String(width)} pixels should be one centred line as wide as its text`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Brief');
      await patch(mira, baseURL, board, { brief: 'Collect ideas' });
      const page = await mira.newPage();
      await page.setViewportSize({ width, height: 844 });

      await page.goto(`/boards/${board}`);

      const words = strip(page).getByText('Collect ideas');
      await expect(words).toBeVisible();
      const [bar, inner] = await Promise.all([boxOf(strip(page)), boxOf(words)]);
      expect(bar.height).toBeCloseTo(44, 0);
      expect(bar.width - inner.width).toBeCloseTo(32, 0);
      expect(Math.abs(bar.x + bar.width / 2 - width / 2)).toBeLessThan(2);
      expect(Math.abs(bar.y + bar.height / 2 - (inner.y + inner.height / 2))).toBeLessThan(1);
    });
  }

  test('WRK-02 AK1: with a long brief on a phone should show two lines and the rest on demand', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Long brief');
    const brief = `Collect ideas for the yard: ${'one thought on each note, '.repeat(4)}`.trim();
    await patch(mira, baseURL, board, { brief });
    const page = await mira.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/boards/${board}`);
    const words = strip(page).getByText(brief);
    await expect(words).toHaveAttribute('title', brief);
    const { height } = await boxOf(words);

    await strip(page).getByRole('button', { name: 'More' }).click();

    await expect.poll(async () => (await boxOf(words)).height).toBeGreaterThan(height * 1.4);
    expect(height).toBeLessThan(50);
    expect(await overflow(page)).toBe(0);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-08 AK1: with a phone in ${colorScheme} should offer strip and menu without violation`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Phone');
      await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
      const page = await mira.newPage();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme });
      await page.goto(`/boards/${board}`);
      await strip(page).getByRole('button', { name: 'Timer' }).click();
      await expect(strip(page).getByRole('button', { name: 'Pause' })).toBeVisible();

      await menuButton(page).click();

      await expect(page.getByRole('button', { name: 'Start timer' })).toBeVisible();
      await expectAccessible(page);
      expect(await overflow(page)).toBe(0);
      expect(await tooSmall(page, 24)).toEqual([]);
    });
  }
}
