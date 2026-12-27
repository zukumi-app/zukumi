import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  centerOf,
  chooseWithin,
  clickObject,
  objectOn,
  openBoardPage,
  tooSmall,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test, type DemoKey } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const question = (page: Page): Locator => page.getByRole('dialog', { name: /^Hide/ });
const sign = (page: Page): Locator => page.getByRole('button', { name: /^Hidden from others: / });
const closedFrame = (page: Page): Locator => objectOn(page, 'Frame: Later. Contents hidden');
const note = (page: Page): Locator => objectOn(page, /^Note, .*: Surprise/);

if (needsServer) {
  /** Mira has prepared a note in a frame. Aylin has the board open and may edit it. */
  async function prepared(
    signIn: (person: DemoKey) => Promise<BrowserContext>,
    baseURL: string | undefined,
  ): Promise<{ host: Page; other: Page }> {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Agenda', aylin);
    const host = await openBoardPage(mira, board);
    await writeNotes(host, 'Surprise');
    await openMenu(host, /Surprise/);
    await chooseWithin(host, 'Arrange', 'Frame around selection');
    await host.keyboard.type('Later');
    await host.keyboard.press('Escape');
    const other = await openBoardPage(aylin, board);
    await expect(note(other)).toBeVisible();
    return { host, other };
  }

  async function openMenu(page: Page, name: string | RegExp): Promise<void> {
    await clickObject(page, name);
    await page.keyboard.press('Shift+F10');
  }

  async function askToHideFrame(page: Page): Promise<void> {
    await page.keyboard.press('Escape');
    await objectOn(page, 'Frame: Later').focus();
    await page.keyboard.press('Shift+F10');
    await chooseWithin(page, 'More', 'Hide from others …');
    await question(page).getByRole('button', { name: 'Hide', exact: true }).click();
  }

  async function hideFrame(page: Page): Promise<void> {
    await askToHideFrame(page);
    await expect(sign(page)).toBeVisible();
  }

  test('WRK-13 AK1: with a frame hidden should leave others only its title', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);

    await hideFrame(host);

    await expect(closedFrame(other)).toBeVisible();
    await expect(note(other)).toHaveCount(0);
    await expect(sign(other)).toHaveCount(0);
    await expect(other.getByText('Contents hidden', { exact: true })).toBeVisible();
  });

  test('WRK-13 AK1, ZFL-09 AK2: with something protected in it should tell whoever may only edit why the frame stays visible', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    await openMenu(host, /Surprise/);
    await chooseWithin(host, 'More', 'Protect');
    await expect(objectOn(other, /Surprise.*Protected/)).toBeVisible();

    await askToHideFrame(other);

    await expect(other.getByText('Something here is protected.').first()).toBeVisible();
    await expect(sign(other)).toHaveCount(0);
    await expect(objectOn(host, /Surprise.*Protected/)).toBeVisible();
  });

  test('WRK-13 AK3: with the question open should say that others may have seen the contents', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    await host.keyboard.press('Escape');
    await objectOn(host, 'Frame: Later').focus();
    await host.keyboard.press('Shift+F10');

    await chooseWithin(host, 'More', 'Hide from others …');

    await expect(question(host)).toContainText('Whoever already had the board open may have seen');
    await expect(question(host).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await expectAccessible(host, true);
    await expect(note(other)).toBeVisible();
  });

  test('WRK-13 AK5: with the contents shown again should bring everything back for everybody', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    await hideFrame(host);
    await expect(note(other)).toHaveCount(0);
    await sign(host).click();

    await host.getByRole('button', { name: 'Show to everybody', exact: true }).click();

    await expect(note(other)).toBeVisible();
    await expect(note(host)).toBeVisible();
    await expect(objectOn(other, 'Frame: Later')).toBeVisible();
    await expect(sign(host)).toHaveCount(0);
  });

  test('WRK-13 AK1: with the keyboard only should hide the contents and show them again', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    await host.keyboard.press('Escape');
    await objectOn(host, 'Frame: Later').focus();
    await host.keyboard.press('Shift+F10');
    await expect(host.getByRole('menuitem').first()).toBeFocused();
    await host.keyboard.type('More');
    await host.keyboard.press('ArrowRight');
    const hide = host.getByRole('menuitem', { name: 'Hide from others …' });
    await expect(hide).toBeVisible();
    await host.keyboard.type('Hide');
    await expect(hide).toBeFocused();
    await host.keyboard.press('Enter');
    await expect(question(host).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await host.keyboard.press('Tab');
    await host.keyboard.press('Enter');
    await expect(note(other)).toHaveCount(0);
    await sign(host).focus();
    await host.keyboard.press('Enter');
    await expect(host.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await host.keyboard.press('Tab');

    await host.keyboard.press('Enter');

    await expect(note(other)).toBeVisible();
  });

  test('WRK-13 AK3: with the question cancelled should hide nothing and lead back to the frame', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    await host.keyboard.press('Escape');
    await objectOn(host, 'Frame: Later').focus();
    await host.keyboard.press('Shift+F10');
    await chooseWithin(host, 'More', 'Hide from others …');
    await expect(question(host).getByRole('button', { name: 'Cancel' })).toBeFocused();

    await host.keyboard.press('Enter');

    await expect(question(host)).toHaveCount(0);
    await expect(objectOn(host, 'Frame: Later')).toBeFocused();
    await expect(sign(host)).toHaveCount(0);
    await expect(note(other)).toBeVisible();
  });

  test('WRK-13 AK1: with a mistake should take the hiding back from the notice', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    await hideFrame(host);
    await expect(note(other)).toHaveCount(0);

    await host.getByRole('button', { name: 'Undo', exact: true }).last().click();

    await expect(note(other)).toBeVisible();
  });

  test('WRK-13 AK4: with a note written over hidden contents should keep it outside of the frame', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    await hideFrame(host);
    await expect(closedFrame(other)).toBeVisible();
    const { x, y } = await centerOf(closedFrame(other));

    await other.keyboard.press('n');
    await other.mouse.click(x, y);
    await expect(writingField(other)).toBeFocused();
    await other.keyboard.type('My own idea');
    await other.keyboard.press('Escape');

    await expect(objectOn(host, /My own idea/)).toBeVisible();
    await expect(
      other.getByRole('banner').getByText('Saved', { exact: true }).first(),
    ).toBeAttached();
    await expect(other.getByText('This object is protected')).toHaveCount(0);
  });

  test('ZUS-11 AK2: with a single object hidden should mark its place only for who may see it', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    await openMenu(host, /Surprise/);
    await chooseWithin(host, 'More', 'Hide from others …');

    await question(host).getByRole('button', { name: 'Hide', exact: true }).click();

    await expect(sign(host)).toHaveAccessibleName(
      'Hidden from others: Surprise. Show to everybody …',
    );
    await expect(note(other)).toHaveCount(0);
    await expect(objectOn(other, 'Frame: Later')).toBeVisible();
    await expect(sign(other)).toHaveCount(0);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`WRK-13 AK1, BAR-01 AK1: with the ${scheme} scheme should show accessible signs that can be pressed`, async ({
      signIn,
      baseURL,
    }) => {
      const { host, other } = await prepared(signIn, baseURL);
      await host.emulateMedia({ colorScheme: scheme });
      await other.emulateMedia({ colorScheme: scheme });

      await hideFrame(host);

      await expect(closedFrame(other)).toBeVisible();
      await expectAccessible(host);
      await expectAccessible(other);
      expect(await tooSmall(host, 24)).toEqual([]);
      await test.info().attach('host', { body: await host.screenshot(), contentType: 'image/png' });
      await test
        .info()
        .attach('other', { body: await other.screenshot(), contentType: 'image/png' });
    });
  }
}
