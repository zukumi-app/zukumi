import { expect } from '@playwright/test';
import { openBoardPage, showBoard } from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { strip, menuButton, announced, put, boxOf } from '../support/workshop.ts';

if (needsServer) {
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
    await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(mira, board);

    await strip(page).getByRole('button', { name: 'Pause' }).click();

    await expect(strip(page).getByText('Paused')).toBeVisible();
    await expect(strip(page).getByRole('button', { name: 'Resume' })).toBeVisible();
  });

  test('BAR-04 AK2: with the timer paused by keyboard should keep the focus on the button', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Pause by key');
    await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(mira, board);
    const { promise: isAllowed, resolve: allow } = Promise.withResolvers<undefined>();
    await page.route('**/workshop/time', async (route) => {
      await isAllowed;
      await route.continue();
    });
    await strip(page).getByRole('button', { name: 'Pause' }).focus();

    await page.keyboard.press('Enter');

    await expect(strip(page).getByRole('button', { name: 'Pause' })).toBeDisabled();
    allow(undefined);
    const resume = strip(page).getByRole('button', { name: 'Resume' });
    await expect(resume).toBeEnabled();
    await expect(resume).toBeFocused();
  });

  test('WRK-03 AK1: with one more minute should count from there', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'One more');
    await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(mira, board);

    await strip(page).getByRole('button', { name: '+1 minute' }).click();

    await expect(strip(page).getByRole('timer')).toContainText(/^5:\d\d/);
  });

  test('WRK-03 AK1: with one more minute asked for three times at once should count all three', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Three more');
    await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(mira, board);
    const { promise: isAllowed, resolve: allow } = Promise.withResolvers<undefined>();
    await page.route('**/workshop/time', async (route) => {
      await isAllowed;
      await route.continue();
    });
    const more = strip(page).getByRole('button', { name: '+1 minute' });
    await more.click();
    await more.click();
    await more.click();

    allow(undefined);

    await expect(strip(page).getByRole('timer')).toContainText(/^(8:00|7:[345]\d)/);
  });

  test('WRK-03 AK1: with five more minutes should count from there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Five more');
    await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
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
    await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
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
      await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
      const page = await mira.newPage();
      await ownPreferences(page, { timerSound: isOn });
      await page.addInitScript(() => {
        globalThis.OscillatorNode = class extends OscillatorNode {
          override start(when?: number): void {
            const { dataset } = document.documentElement;
            dataset['tones'] = String(Number(dataset['tones'] ?? 0) + 1);
            super.start(when);
          }
        };
      });
      await showBoard(page, board);

      await strip(page).getByRole('button', { name: 'End', exact: true }).click();

      await expect(announced(page, 'Time is up.')).toHaveCount(1);
      const played = await page.evaluate(() =>
        Number(document.documentElement.dataset['tones'] ?? 0),
      );
      expect(played).toBe(tones);
    });
  }

  test('WRK-03 AK2: with the time passing ten minutes and then paused should move nothing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Still');
    const page = await openBoardPage(mira, board);
    await put(mira, { baseURL, board }, 'timer', { durationMs: 602_000 });
    await expect(strip(page).getByText('10:01', { exact: true })).toBeVisible();
    const button = strip(page).getByRole('button', { name: '+1 minute' });
    const before = [await boxOf(strip(page)), await boxOf(button)];

    await expect(strip(page).getByText('9:59', { exact: true })).toBeVisible();
    await strip(page).getByRole('button', { name: 'Pause' }).click();
    await expect(strip(page).getByRole('button', { name: 'Resume' })).toBeVisible();

    expect([await boxOf(strip(page)), await boxOf(button)]).toEqual(before);
  });
}
