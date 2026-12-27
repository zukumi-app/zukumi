import { expect, type Locator, type Page } from '@playwright/test';
import { tooSmall } from '../board-page.ts';
import { expectAccessible, overflow, test } from '../fixtures.ts';
import { board } from '../mock-api.ts';

const newBoard = (page: Page): Locator => page.getByRole('button', { name: 'New board' });
const looks = (['light', 'dark'] as const).flatMap((colorScheme) =>
  [390, 1280].map((width) => ({ colorScheme, width })),
);

/** The line around a button in focus, as the browser draws it. */
function outlineOf(button: Locator): Promise<{ style: string; width: number }> {
  return button.evaluate((element) => {
    const { outlineStyle, outlineWidth } = getComputedStyle(element);
    return { style: outlineStyle, width: Number.parseFloat(outlineWidth) };
  });
}

for (const { colorScheme, width } of looks) {
  test(`BAR-08 AK1: with buttons in ${colorScheme} at ${String(width)} pixels should be easy to hit and read`, async ({
    quietPage,
    api,
  }, testInfo) => {
    await quietPage.emulateMedia({ colorScheme });
    await quietPage.setViewportSize({ width, height: 844 });

    api.boards(board(1));

    await quietPage.goto('/');

    await expect(newBoard(quietPage)).toBeVisible();
    expect(await overflow(quietPage)).toBe(0);
    expect(await tooSmall(quietPage, 24)).toEqual([]);
    await expectAccessible(quietPage);
    await testInfo.attach('buttons', {
      body: await quietPage.screenshot(),
      contentType: 'image/png',
    });
  });
}

test('BAR-04: with a button reached by keyboard should show a line around it', async ({
  quietPage,
  api,
  browserName,
}) => {
  // On a Mac, Safari only stops at buttons with the option key.
  const next = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  api.boards(board(1));
  await quietPage.goto('/');
  await expect(newBoard(quietPage)).toBeVisible();
  const before = await outlineOf(newBoard(quietPage));

  await expect(async () => {
    await quietPage.keyboard.press(next);
    await expect(newBoard(quietPage)).toBeFocused({ timeout: 50 });
  }).toPass({ intervals: [0] });

  const { style, width } = await outlineOf(newBoard(quietPage));
  expect(style).not.toBe('none');
  expect(width).toBeGreaterThanOrEqual(2);
  expect(before.style === 'none' || before.width === 0).toBe(true);
});

test('with a symbol before the label should show both and only read the label', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');

  const symbol = newBoard(quietPage).locator('svg');
  await expect(symbol).toBeVisible();
  await expect(newBoard(quietPage)).toHaveAccessibleName('New board');
  const [icon, label] = await Promise.all([
    symbol.boundingBox(),
    newBoard(quietPage).getByText('New board').boundingBox(),
  ]);
  expect((icon?.x ?? 0) + (icon?.width ?? 0)).toBeLessThanOrEqual(label?.x ?? 0);
});

test('with a place to lead to should be a link that opens the page', async ({ quietPage, api }) => {
  api.boards(board(1));
  await quietPage.goto('/');
  const link = quietPage.getByRole('link', { name: 'Trash' });
  await expect(link).toHaveAttribute('href', '/trash');

  await link.click();

  await expect(quietPage).toHaveURL(/\/trash$/);
});

test('with something running should be off and not do it twice', async ({ quietPage, api }) => {
  let answer = (): void => undefined;
  const isAnswered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  let count = 0;
  await quietPage.route('**/api/boards', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    count += 1;
    await isAnswered;
    return route.fulfill({ status: 201, json: board(1) });
  });
  api.boards(board(1));
  await quietPage.goto('/');

  await newBoard(quietPage).click();

  await expect(newBoard(quietPage)).toBeDisabled();
  await expect(newBoard(quietPage)).toHaveCSS('cursor', 'not-allowed');
  await newBoard(quietPage).click({ force: true });
  expect(count).toBe(1);
  answer();
});
