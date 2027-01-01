import { expect, type Locator } from '@playwright/test';
import { test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { openBoardView } from '../visual/board-views.ts';

interface Place {
  readonly width: number;
  readonly middle: number;
}

async function placeOf(part: Locator): Promise<Place> {
  const box = await part.boundingBox();
  if (box === null) throw new Error('Nothing is shown there');
  return { width: box.width, middle: box.y + box.height / 2 };
}

if (needsServer) {
  test('with a photo should fill the circle of the own menu and stand in the middle of a line of the list', async ({
    signIn,
    baseURL,
  }) => {
    const look = { name: 'light', colorScheme: 'light', width: 1440, height: 900 } as const;
    const page = await openBoardView(await signIn('mira'), baseURL, 'board-empty', look);
    const menu = page.getByRole('button', { name: /^Mira/ });

    const [circle, photo] = [await placeOf(menu), await placeOf(menu.locator('svg'))];
    const face = await placeOf(menu.locator('image'));

    expect(Math.abs(photo.width - circle.width)).toBeLessThan(0.5);
    expect(Math.abs(face.middle - circle.middle)).toBeLessThan(0.5);

    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /1 person here/ }).click();
    const people = page.getByRole('complementary', { name: 'People' });
    const line = people.getByRole('listitem').first();
    const [row, small] = [await placeOf(line), await placeOf(line.locator('image'))];
    expect(Math.abs(small.middle - row.middle)).toBeLessThan(1);
  });

  test('with photos should show them in the middle of the cards to sign in', async ({
    openBrowser,
  }) => {
    const page = await (await openBrowser()).newPage();
    await page.goto('/sign-in');
    const cards = page.getByRole('list', { name: 'Fictional people' }).getByRole('button');
    await expect(cards.locator('image')).toHaveCount(5);

    for (const card of await cards.all()) {
      const [whole, photo] = [await placeOf(card), await placeOf(card.locator('image'))];
      expect(Math.abs(photo.middle - whole.middle)).toBeLessThan(1);
    }
  });
}
