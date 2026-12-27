import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { leaveFirstNote, openBoardPage, showBoard, tooSmall } from '../board-page.ts';
import { expectAccessible, overflow, selectOption } from '../fixtures.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const strip = (page: Page) => page.getByRole('region', { name: 'Workshop' });
const menuButton = (page: Page) => page.getByRole('button', { name: 'Workshop', exact: true });
const announced = (page: Page, text: string) =>
  page.locator('[aria-live]').filter({ hasText: text });

/** Sets the workshop up over HTTP, for tests about what follows. */
async function put(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
  path: string,
  data: object,
): Promise<void> {
  const response = await context.request.put(`/api/boards/${board}/workshop/${path}`, {
    data,
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(200);
}

async function patch(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
  data: object,
): Promise<void> {
  const response = await context.request.patch(`/api/boards/${board}/workshop`, {
    data,
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(200);
}

async function boxOf(
  element: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await element.boundingBox();
  if (box === null) throw new Error('It is not on the page');
  return box;
}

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

  test('WRK-03 AK1: with five minutes chosen should show the time to the moderator', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Timer'));
    await menuButton(page).click();
    await page.getByRole('button', { name: 'Start timer' }).click();

    await page.getByRole('button', { name: '5 minutes', exact: true }).click();

    await expect(strip(page).getByRole('timer')).toContainText(/^(5:00|4:5\d)/);
    await expect(announced(page, 'Time is running: 5 minutes.')).toHaveCount(1);
  });

  test('WRK-03 AK1: with a time typed in should start exactly this one', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Free time'));
    await menuButton(page).click();
    await page.getByRole('button', { name: 'Start timer' }).click();
    await page.getByLabel('Minutes').fill('90');
    await page.getByLabel('Seconds').fill('30');

    await page.getByRole('button', { name: 'Start timer' }).click();

    await expect(strip(page).getByRole('timer')).toContainText(/^1:30:(30|2\d)/);
  });

  test('WRK-03 AK1: with less than ten seconds typed in should say what is possible', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Too short'));
    await menuButton(page).click();
    await page.getByRole('button', { name: 'Start timer' }).click();
    await page.getByLabel('Minutes').fill('0');
    await page.getByLabel('Seconds').fill('9');

    await page.getByRole('button', { name: 'Start timer' }).click();

    await expect(page.getByRole('alert')).toHaveText('Choose between 10 seconds and 3 hours.');
    await expect(strip(page)).toHaveCount(0);
  });

  test('WRK-03 AK1: with the timer paused should stand still', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Pause');
    await put(mira, baseURL, board, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(mira, board);

    await strip(page).getByRole('button', { name: 'Pause' }).click();

    await expect(strip(page).getByText('Paused')).toBeVisible();
    await expect(strip(page).getByRole('button', { name: 'Resume' })).toBeVisible();
  });

  test('WRK-03 AK1: with one more minute should count from there', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'One more');
    await put(mira, baseURL, board, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(mira, board);

    await strip(page).getByRole('button', { name: '+1 minute' }).click();

    await expect(strip(page).getByRole('timer')).toContainText(/^5:\d\d/);
  });

  test('WRK-03 AK1: with five more minutes should count from there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Five more');
    await put(mira, baseURL, board, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(mira, board);

    await strip(page).getByRole('button', { name: '+5 minutes' }).click();

    await expect(strip(page).getByRole('timer')).toContainText(/^9:\d\d/);
  });

  test('WRK-03 AK3: with the timer ended should show and announce it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'The end');
    await put(mira, baseURL, board, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(mira, board);

    await strip(page).getByRole('button', { name: 'End', exact: true }).click();

    await expect(strip(page).getByText('Time is up')).toBeVisible();
    await expect(announced(page, 'Time is up.')).toHaveCount(1);
  });

  for (const [isOn, tones] of [
    [true, 2],
    [false, 0],
  ] as const) {
    test(`WRK-03 AK3: with the sound switched ${isOn ? 'on' : 'off'} should play ${String(tones)} tones at the end`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Sound');
      await put(mira, baseURL, board, 'timer', { durationMs: 300_000 });
      const page = await mira.newPage();
      await ownPreferences(page, { timerSound: isOn });
      await page.addInitScript(() => {
        globalThis.OscillatorNode = class extends OscillatorNode {
          override start(when?: number): void {
            const { dataset } = document.documentElement;
            dataset.tones = String(Number(dataset.tones ?? 0) + 1);
            super.start(when);
          }
        };
      });
      await showBoard(page, board);

      await strip(page).getByRole('button', { name: 'End', exact: true }).click();

      await expect(announced(page, 'Time is up.')).toHaveCount(1);
      const played = await page.evaluate(() => Number(document.documentElement.dataset.tones ?? 0));
      expect(played).toBe(tones);
    });
  }

  test('with the timer removed should leave the board to the notes', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Remove');
    await put(mira, baseURL, board, 'timer', { durationMs: 300_000 });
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
    await page.getByRole('textbox', { name: 'Brief' }).fill('Collect ideas for the yard');

    await page.getByRole('button', { name: 'Save', exact: true }).click();

    await expect(strip(page).getByText('Collect ideas for the yard')).toBeVisible();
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
      setUp: (...board: [BrowserContext, string | undefined, string]) =>
        put(...board, 'timer', { durationMs: 300_000 }),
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

  test('WRK-01 AK2: with the right to view should see the time but no control', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Only looking');
    await giveRight(mira, baseURL, board, await idOf(emil), 'view');
    await put(mira, baseURL, board, 'timer', { durationMs: 300_000 });
    const page = await emil.newPage();

    await page.goto(`/boards/${board}`);

    await expect(strip(page).getByRole('timer')).toBeVisible();
    await expect(strip(page).getByRole('button')).toHaveCount(0);
    await expect(menuButton(page)).toHaveCount(0);
  });

  test('WRK-01 AK4: with somebody else moderating should name them and only offer to ask', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'In charge', aylin);
    await put(mira, baseURL, board, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(aylin, board);

    await menuButton(page).click();

    await expect(page.getByText('Mira Sandhoff is facilitating.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start timer' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Take over' })).toBeVisible();
  });

  test('WRK-01 AK3: with the moderation handed over should name the new person', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Hand over', aylin);
    await put(mira, baseURL, board, 'moderator', { person: await idOf(mira) });
    await openBoardPage(aylin, board);
    const page = await openBoardPage(mira, board);
    await menuButton(page).click();
    await selectOption(page, 'Hand over to', 'Aylin Torun');

    await page.getByRole('button', { name: 'Hand over', exact: true }).click();

    await expect(page.getByText('Aylin Torun is facilitating.')).toBeVisible();
  });

  test('WRK-01 AK4: with a request for the moderation granted should change hands', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Request', aylin);
    await put(mira, baseURL, board, 'moderator', { person: await idOf(mira) });
    const [host, asking] = [await openBoardPage(mira, board), await openBoardPage(aylin, board)];
    await menuButton(asking).click();
    await asking.getByRole('button', { name: 'Take over' }).click();
    await expect(host.getByText('Aylin Torun would like to facilitate.')).toBeVisible();

    await host.getByRole('button', { name: 'Hand over', exact: true }).click();

    await expect(asking.getByText('You are facilitating.')).toBeVisible();
  });

  test('with the workshop finished should take everything away', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Finish');
    await put(mira, baseURL, board, 'timer', { durationMs: 300_000 });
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

  test('WRK-03 AK2: with the time passing ten minutes and then paused should move nothing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Still');
    const page = await openBoardPage(mira, board);
    await put(mira, baseURL, board, 'timer', { durationMs: 602_000 });
    await expect(strip(page).getByText('10:01', { exact: true })).toBeVisible();
    const button = strip(page).getByRole('button', { name: '+1 minute' });
    const before = [await boxOf(strip(page)), await boxOf(button)];

    await expect(strip(page).getByText('9:59', { exact: true })).toBeVisible();
    await strip(page).getByRole('button', { name: 'Pause' }).click();
    await expect(strip(page).getByRole('button', { name: 'Resume' })).toBeVisible();

    expect([await boxOf(strip(page)), await boxOf(button)]).toEqual(before);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-08 AK1: with a phone in ${colorScheme} should offer strip and menu without violation`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Phone');
      await put(mira, baseURL, board, 'timer', { durationMs: 300_000 });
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
