import { expect, type BrowserContext, type Page } from '@playwright/test';
import { leaveFirstNote, openBoardPage, tooSmall } from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, test, type DemoKey } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { phoneView } from '../support/narrow.ts';

const phone = { width: 390, height: 844 };
const view = (page: Page) => page.getByRole('toolbar', { name: 'View' });
const menu = (page: Page) => page.getByRole('menu', { name: /^View, zoom/ });

async function openPhone(
  signIn: (person: DemoKey) => Promise<BrowserContext>,
  baseURL: string | undefined,
): Promise<Page> {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Phone'));
  await leaveFirstNote(page);
  await page.setViewportSize(phone);
  return page;
}

if (needsServer) {
  test('BAR-06: with a phone should show nothing of the view but the zoom, large enough for a finger', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openPhone(signIn, baseURL);

    await expect(view(page).getByRole('button')).toHaveCount(1);
    await expect(phoneView(page)).toHaveText('100%');
    const box = await phoneView(page).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(48);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBe(phone.width);

    await phoneView(page).click();

    await expect(menu(page)).toBeInViewport({ ratio: 1 });
    expect(await tooSmall(page, 24)).toEqual([]);
    expect(await overflow(page)).toBe(0);
    await expectAccessible(page, true);
  });

  test('BAR-06: with the zoom changed several times should keep the menu open and count along', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openPhone(signIn, baseURL);
    await phoneView(page).click();

    await menu(page).getByRole('menuitem', { name: 'Zoom in' }).click();
    await expect(phoneView(page)).toHaveText('135%');
    await menu(page).getByRole('menuitem', { name: 'Zoom 135%, set to 100%' }).click();
    await expect(phoneView(page)).toHaveText('100%');
    await menu(page).getByRole('menuitem', { name: 'Zoom out' }).click();

    await expect(phoneView(page)).not.toHaveText('100%');
    await expect(menu(page)).toBeVisible();
  });

  test('BAR-06: with a place chosen, a second click or Escape should close the menu', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openPhone(signIn, baseURL);

    await phoneView(page).click();
    await menu(page).getByRole('menuitemcheckbox', { name: 'Overview map' }).click();
    await expect(menu(page)).toHaveCount(0);
    await expect(page.getByRole('img', { name: /^Overview map/ })).toBeVisible();

    await phoneView(page).click();
    await expect(menu(page).getByRole('menuitemcheckbox', { name: 'Overview map' })).toBeChecked();
    await phoneView(page).click();
    await expect(menu(page)).toHaveCount(0);

    await phoneView(page).press('Enter');
    await expect(menu(page).getByRole('menuitem', { name: 'Zoom out' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(phoneView(page)).toBeFocused();
  });

  test('BAR-06, Q-08: with a tap before the menu has loaded should open it as soon as it is there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
    const held: string[] = [];
    await mira.route('**/_nuxt/*.js', async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      // Only the menu needs this text.
      if (body.includes('zoom.toHundred')) {
        held.push(route.request().url());
        await isWanted;
      }
      await route.fulfill({ response, body });
    });
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Early'));
    await leaveFirstNote(page);
    await page.setViewportSize(phone);

    await phoneView(page).click();
    await expect.poll(() => held).not.toEqual([]);
    await expect(phoneView(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(menu(page)).toHaveCount(0);
    letItCome(undefined);

    await expect(menu(page)).toBeVisible();
    await menu(page).getByRole('menuitem', { name: 'Zoom in' }).click();
    await expect(phoneView(page)).toHaveText('135%');
  });

  test('BAR-06: with a gesture on the board should close the menu', async ({ signIn, baseURL }) => {
    const page = await openPhone(signIn, baseURL);
    await phoneView(page).click();
    await expect(menu(page)).toBeVisible();

    await page.mouse.move(60, 600);
    await page.mouse.down();
    await page.mouse.move(120, 640, { steps: 5 });

    await expect(menu(page)).toHaveCount(0);
    await page.mouse.up();
  });
}
