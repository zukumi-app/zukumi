import { expect } from '@playwright/test';
import { showBoard } from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { tools, turnAround } from '../support/layout.ts';

if (needsServer) {
  test('PER-02 AK5: with a finger and little room should keep the names of the tools and the button for more', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Sizes');
    const tablet = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      isMobile: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 768, height: 1024 },
    });
    const page = await tablet.newPage();
    await ownPreferences(page, { toolbarSize: 'large', level: 'simple' });
    await showBoard(page, board);
    const more = tools(page).getByRole('button', { name: 'Insert more' });
    const name = await more.getByText('More').boundingBox();

    await expect(more).toBeInViewport({ ratio: 1 });
    expect(name?.width).toBeGreaterThan(20);
    expect(await tools(page).evaluate((bar) => bar.scrollWidth - bar.clientWidth)).toBeGreaterThan(
      40,
    );
    await tablet.close();
  });

  for (const [name, viewport, back, chosen] of [
    ['a phone', { width: 390, height: 800 }, 'ArrowLeft', {}],
    ['all names', { width: 1024, height: 800 }, 'ArrowLeft', { toolbarLabels: 'always' }],
    ['a low window', { width: 1024, height: 400 }, 'ArrowUp', { toolbarSide: 'left' }],
  ] as const) {
    test(`PER-02 AK5: with ${name} should keep the button for more tools in sight and off the focus`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Sizes');
      const page = await mira.newPage();
      await page.setViewportSize(viewport);
      await ownPreferences(page, { toolbarSize: 'large', level: 'simple', ...chosen });
      await showBoard(page, board);
      const more = tools(page).getByRole('button', { name: 'Insert more' });
      const isUncovered = () =>
        tools(page)
          .locator(':focus')
          .evaluate((tool) => {
            const { x, y, width, height } = tool.getBoundingClientRect();
            const points = [
              [x + width - 2, y + height / 2],
              [x + width / 2, y + height - 2],
            ] as const;
            return points.every((point) => tool.contains(document.elementFromPoint(...point)));
          });

      await expect(more).toBeInViewport({ ratio: 1 });
      expect(await tools(page).evaluate((bar) => bar.scrollLeft + bar.scrollTop)).toBe(0);
      await more.focus();
      await page.keyboard.press(back);

      await expect(more).not.toBeFocused();
      await expect.poll(isUncovered).toBe(true);
    });
  }

  for (const [name, viewport, chosen, [x, y]] of [
    ['a phone', { width: 390, height: 800 }, {}, [1, 0]],
    ['a phone from right to left', { width: 390, height: 800 }, {}, [-1, 0]],
    ['a low window', { width: 1024, height: 400 }, { toolbarSide: 'left' }, [0, 1]],
  ] as const) {
    test(`PER-02 AK5: with ${name} should show nothing of the tools beyond the button for more`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Sizes');
      const page = await mira.newPage();
      await page.setViewportSize(viewport);
      await ownPreferences(page, { toolbarSize: 'large', level: 'simple', ...chosen });
      await showBoard(page, board);
      if (x < 0) await turnAround(page);
      const more = tools(page).getByRole('button', { name: 'Insert more' });

      await expect(more).toBeInViewport({ ratio: 1 });
      // Right behind the edge of the button, in the middle and at both corners.
      const isCovered = () =>
        more.evaluate(
          (button, [right, down]) => {
            const box = button.getBoundingClientRect();
            return [0.02, 0.5, 0.98].every((part) =>
              button.contains(
                document.elementFromPoint(
                  right === 0
                    ? box.x + box.width * part
                    : box.x + box.width / 2 + right * (box.width / 2 + 3),
                  down === 0 ? box.y + box.height * part : box.bottom + 3,
                ),
              ),
            );
          },
          [x, y] as const,
        );
      await expect.poll(isCovered).toBe(true);
    });
  }

  test('PER-02 AK5: with a page that gets wider should show the names of the tools again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Sizes');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 1024, height: 800 });
    await ownPreferences(page, { toolbarSize: 'large', level: 'simple' });
    await showBoard(page, board);
    const name = tools(page).getByRole('button', { name: 'Insert more' }).getByText('More');
    const nameWidth = async () => (await name.boundingBox())?.width ?? 0;

    await expect.poll(nameWidth).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1440, height: 800 });

    await expect.poll(nameWidth).toBeGreaterThan(20);
  });
}
