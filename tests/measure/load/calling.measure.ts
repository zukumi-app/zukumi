import { loadavg } from 'node:os';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { createFilledBoard } from '../../../apps/server/measure/prepare.ts';
import { connect, type Database } from '../../../apps/server/src/database/database.ts';
import { quiet } from '../engine/playground.ts';
import { record } from '../record.ts';
import { observeCalls, observePictures } from './calling.ts';
import { address } from './stack.ts';
import { idOf } from '../../e2e/real-server.ts';

const rounds = Number(process.env['MEASURED_ROUNDS'] ?? '3');
const callsPerRound = 5;
/** Longest time from the click, or from coming back to the tab. */
const limit = 300;
/** Whoever has just moved the view is left where they are. */
const restMs = 3_500;

let database: Database;

test.beforeAll(() => {
  database = connect(process.env['MEASURED_DATABASE'] ?? '');
});

test.afterAll(async () => {
  await database.destroy();
});

/** Opens a page of its own browser window and tells who it belongs to. */
async function openAs(browser: Browser, person: string): Promise<{ page: Page; id: string }> {
  const context = await browser.newContext();
  const response = await context.request.post('/auth/demo', {
    data: { person },
    headers: { origin: address },
  });
  expect(response.status()).toBe(200);
  const id = await idOf(context);
  const page = await context.newPage();
  await page.addInitScript(observeCalls);
  await page.addInitScript(observePictures);
  return { page, id };
}

async function openBoard(page: Page, board: string): Promise<void> {
  await page.goto(`/boards/${board}`);
  await expect(page.getByRole('banner').getByText('Saved', { exact: true }).first()).toBeVisible();
  await quiet(page);
}

/** Moves the view to where no note is, and makes sure of it. */
async function leaveNotes(page: Page): Promise<void> {
  await page.mouse.move(960, 540);
  await page.mouse.wheel(0, 5_000);
  await quiet(page);
  await page.evaluate(() => {
    window.calling.watch();
  });
  await page.mouse.wheel(0, 200);
  await quiet(page);
  expect(await page.evaluate(() => window.calling.seenAt)).toBeNull();
  await page.waitForTimeout(restMs);
}

async function callEverybody(page: Page): Promise<number> {
  await page.getByRole('button', { name: 'Workshop', exact: true }).click();
  await page.getByRole('button', { name: 'Bring everyone to me' }).click();
  return page.evaluate(() => window.calling.clickedAt);
}

async function seenAt(page: Page): Promise<number> {
  await page.waitForFunction(() => window.calling.seenAt !== null, undefined, { timeout: 10_000 });
  return page.evaluate(() => window.calling.seenAt ?? NaN);
}

async function callOnce(host: Page, other: Page): Promise<number> {
  await leaveNotes(other);
  const clickedAt = await callEverybody(host);
  return (await seenAt(other)) - clickedAt;
}

/** The call arrives while nobody looks. What counts is how long it takes after coming back. */
async function callWhileHidden(host: Page, other: Page): Promise<number> {
  await leaveNotes(other);
  await other.evaluate(() => {
    window.calling.hide();
  });
  await callEverybody(host);
  // Attached is enough, because the page draws nothing meanwhile.
  await other.getByText('has brought everyone together').last().waitFor({ state: 'attached' });
  const shownAt = await other.evaluate(() => window.calling.show());
  return (await seenAt(other)) - shownAt;
}

test('ZUS-03 AK2: everybody called to one place, with the tab in view and behind another', async ({
  browser,
}) => {
  const loadBefore = loadavg()[0] ?? NaN;
  const [host, other] = [await openAs(browser, 'mira'), await openAs(browser, 'aylin')];
  const board = await createFilledBoard(database, 500);
  await database
    .insertInto('board_access')
    .values({ board_id: board, account_id: other.id, access_right: 'edit' })
    .execute();
  await openBoard(host.page, board);
  await openBoard(other.page, board);

  const lines: string[] = [];
  for (let round = 0; round < rounds; round += 1) {
    for (const [key, call] of [
      ['called', callOnce],
      ['called while hidden', callWhileHidden],
    ] as const) {
      const times: number[] = [];
      for (let count = 0; count < callsPerRound; count += 1) {
        times.push(await call(host.page, other.page));
      }
      // The requirement names a limit for every single call.
      const value = Math.max(...times);
      record({
        ...{ requirement: 'ZUS-03 AK2', subject: '500 notes, two people', unit: 'ms' },
        ...{ key, value, limit },
      });
      lines.push(`    ${key}: ${times.map((time) => time.toFixed(0)).join(', ')} ms`);
    }
  }

  const load = [loadBefore, loadavg()[0] ?? NaN].map((value) => value.toFixed(0)).join(' to ');
  process.stdout.write(
    [
      '\nZUS-03 AK2, from the click or from coming back until the others see the place',
      `  goal: at most ${String(limit)} ms, load ${load}, Chromium ${browser.version()}`,
      ...lines,
      '',
    ].join('\n'),
  );
});
