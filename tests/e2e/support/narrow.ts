import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { objectOn, showBoard, writeNotes } from '../board-page.ts';
import { createBoard } from '../real-server.ts';

/** What is left of a page 1280 px wide when the browser enlarges it. */
export const zooms = [
  { zoom: '200 %', width: 640, height: 400 },
  { zoom: '400 %', width: 320, height: 256 },
] as const;

/** A vote shows a bar above the board, so that not all bars have room at once. */
export async function openEnlargedWithVote(
  context: BrowserContext,
  baseURL: string | undefined,
): Promise<Page> {
  const board = await createBoard(context, baseURL, 'Enlarged');
  const page = await context.newPage();
  await page.setViewportSize({ width: 320, height: 256 });
  await showBoard(page, board);
  await writeNotes(page, 'One');
  const response = await context.request.post(`/api/boards/${board}/votes`, {
    data: {
      question: 'What comes first?',
      perPerson: 3,
      perObject: 1,
      guestsMayVote: false,
      frame: null,
      durationMs: null,
      endsAt: null,
    },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(201);
  await expect(page.getByRole('button', { name: 'End vote' })).toBeEnabled();
  // With this line the bar has its final height.
  await expect(page.getByText('0 of 1 people done')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
  return page;
}

/** The only button for the view on a phone. It says the zoom. */
export function phoneView(page: Page): Locator {
  return page.getByRole('button', { name: /^View, zoom \d+%$/ });
}

/** On a phone the choice stands in the menu for the view. */
export async function showEverything(page: Page): Promise<void> {
  await phoneView(page).click();
  await page.getByRole('menuitem', { name: 'Show everything' }).click();
}

/** Whether nothing cuts off or covers a control. */
export function isWholeInSight(control: Locator): Promise<boolean> {
  return control.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    // The middle of every edge, because corners are round.
    const edges = [
      [left + 1, y],
      [right - 1, y],
      [x, top + 1],
      [x, bottom - 1],
    ] as const;
    return edges.every((edge) => element.contains(document.elementFromPoint(...edge)));
  });
}

/** A place on the first note that no bar covers. */
export async function pointOnBoard(page: Page): Promise<{ x: number; y: number }> {
  const box = await objectOn(page, /^Note, Straw: One/).boundingBox();
  if (box === null) throw new Error('The note is not shown');
  const point = await page.evaluate(({ x: left, y: top, width, height }) => {
    const canvas = document.querySelector('[data-area="canvas"]');
    for (let y = top + 20; y < Math.min(top + height - 20, innerHeight - 4); y += 4) {
      for (let x = left + 20; x < left + width - 20; x += 4) {
        const around = [-6, 6].map((by) => document.elementFromPoint(x, y + by));
        if (around.every((found) => canvas?.contains(found) === true)) return { x, y };
      }
    }
    return null;
  }, box);
  if (point === null) throw new Error('Bars cover the whole note');
  return point;
}
