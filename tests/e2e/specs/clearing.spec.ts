import { expect, type BrowserContext, type Page } from '@playwright/test';
import { chooseWithin, clickObject, objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test, type DemoKey } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selected objects' });
const question = (page: Page) => page.getByRole('dialog', { name: /^Clear the contents of/ });
/** At the note. The bar of whoever has selected it shows the own reaction as well. */
const heart = (page: Page) => page.getByRole('application').getByText('❤️ 1');

if (needsServer) {
  /** Mira has two notes, and Jonas likes the one he has selected. */
  async function used(
    signIn: (person: DemoKey) => Promise<BrowserContext>,
    baseURL: string | undefined,
  ): Promise<{ host: Page; other: Page }> {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Second group', jonas);
    const host = await openBoardPage(mira, board);
    await writeNotes(host, 'Bread', 'Milk');
    const other = await openBoardPage(jonas, board);
    await clickObject(other, /Bread/);
    await bar(other).getByRole('button', { name: 'React' }).click();
    await other.getByRole('button', { name: 'Heart' }).click();
    await expect(heart(host)).toBeVisible();
    return { host, other };
  }

  async function askToClear(page: Page): Promise<void> {
    await page.keyboard.press('ControlOrMeta+a');
    await bar(page).getByRole('button', { name: 'More', exact: true }).click();
    await chooseWithin(page, 'Edit', 'Clear contents …');
    await expect(question(page)).toBeVisible();
  }

  test('WRK-14 AK1, AK2: with the contents cleared should leave everybody the empty notes', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await used(signIn, baseURL);
    await askToClear(host);
    await expect(question(host)).toHaveAccessibleName('Clear the contents of 2 objects?');
    await expect(question(host).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await expectAccessible(host, true);

    await question(host).getByRole('button', { name: 'Clear contents' }).click();

    await expect(host.getByText('Contents of 2 objects cleared.')).toBeVisible();
    await expect(objectOn(other, /Bread|Milk/)).toHaveCount(0);
    await expect(objectOn(other, /^Note/)).toHaveCount(2);
    await expect(heart(other)).toHaveCount(0);
  });

  test('WRK-14 AK2: with one step back should bring texts and reactions back for everybody', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await used(signIn, baseURL);
    await askToClear(host);
    await question(host).getByRole('button', { name: 'Clear contents' }).click();
    await expect(objectOn(other, /Bread|Milk/)).toHaveCount(0);

    await host.getByRole('button', { name: 'Undo', exact: true }).last().click();

    await expect(objectOn(other, /Bread|Milk/)).toHaveCount(2);
    await expect(heart(other)).toBeVisible();
    await expect(heart(host)).toBeVisible();
  });

  test('WRK-14 AK2: with the question cancelled should clear nothing and lead back to the notes', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await used(signIn, baseURL);
    // The note written last still has the focus.
    await host.keyboard.press('ControlOrMeta+a');
    await host.keyboard.press('Shift+F10');
    await chooseWithin(host, 'Edit', 'Clear contents …');
    await expect(question(host).getByRole('button', { name: 'Cancel' })).toBeFocused();

    await host.keyboard.press('Enter');

    await expect(question(host)).toHaveCount(0);
    await expect(objectOn(host, /Bread|Milk/).and(host.locator(':focus'))).toHaveCount(1);
    await expect(objectOn(host, /Bread|Milk/)).toHaveCount(2);
  });

  test('ZFL-13 AK4: with no version of before should clear nothing, say why and offer to try again', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await used(signIn, baseURL);
    await host.route('**/api/boards/*/versions', (route) => route.abort());
    await askToClear(host);
    await question(host).getByRole('button', { name: 'Clear contents' }).click();
    await expect(question(host).getByRole('alert')).toContainText('Nothing was cleared.');
    await expect(objectOn(other, /Bread|Milk/)).toHaveCount(2);
    await expectAccessible(host, true);
    await host.unroute('**/api/boards/*/versions');

    await question(host).getByRole('button', { name: 'Try again' }).click();

    await expect(question(host)).toHaveCount(0);
    await expect(objectOn(other, /Bread|Milk/)).toHaveCount(0);
  });

  test('WRK-14 AK3: with a locked note should name it and leave it, by keyboard only', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await used(signIn, baseURL);
    // The note written last is still selected.
    await expect(objectOn(host, /Milk/)).toBeFocused();
    await host.keyboard.press('ControlOrMeta+Shift+l');
    await expect(objectOn(host, /Milk.*Locked/)).toBeVisible();
    await objectOn(host, /Bread/).focus();
    await host.keyboard.press('ControlOrMeta+a');
    await host.keyboard.press('Shift+F10');
    await expect(host.getByRole('menuitem').first()).toBeFocused();
    await host.keyboard.type('Edit');
    await host.keyboard.press('Enter');
    await expect(host.getByRole('menu')).toHaveCount(2);
    await host.keyboard.type('Clear');
    await host.keyboard.press('Enter');
    await expect(question(host)).toContainText('1 locked or protected object stays as it is.');
    await expect(question(host).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await host.keyboard.press('Tab');

    await host.keyboard.press('Enter');

    await expect(objectOn(host, /Bread/)).toHaveCount(0);
    await expect(objectOn(host, /Milk/)).toBeVisible();
  });
}
