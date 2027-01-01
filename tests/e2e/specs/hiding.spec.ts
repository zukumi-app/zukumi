import { readFile } from 'node:fs/promises';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  centerOf,
  chooseWithin,
  clickObject,
  inBoardMenu,
  objectOn,
  openBoardPage,
  tooSmall,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { hold } from '../first-sentence.ts';
import { colorOn } from '../pixels.ts';
import { createBoard, idOf, test, type DemoKey } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { insertNotes } from '../support/export.ts';

const question = (page: Page): Locator => page.getByRole('dialog', { name: /^Hide/ });
const sign = (page: Page): Locator => page.getByRole('button', { name: /^Hidden from others: / });
const closedFrame = (page: Page): Locator => objectOn(page, 'Frame: Later. Contents hidden');
const note = (page: Page): Locator => objectOn(page, /^Note, .*: Surprise/);

/** How colourful the frame is below the words of its note. What is hidden is only drawn, without an element. */
async function noteColour(page: Page): Promise<number> {
  const color = await colorOn(closedFrame(page), 0.5, 0.75);
  return Math.max(...color) - Math.min(...color);
}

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

  test('WRK-13 AK2, SVE-05 AK2: with the export open should not save what is hidden meanwhile', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    await (await inBoardMenu(other, 'Export …', { within: 'Export and files' })).click();
    const exporting = other.getByRole('dialog', { name: 'Export board' });
    await exporting.getByRole('radio', { name: 'Drawing (SVG)' }).click();
    const download = exporting.getByRole('button', { name: 'Download' });
    await expect(download).toHaveAttribute('aria-disabled', 'false');

    await hideFrame(host);
    await expect(note(other)).toHaveCount(0);
    const saved = other.waitForEvent('download');
    await download.click();

    const content = await readFile(await (await saved).path(), 'utf8');
    expect(content).toContain('Later');
    expect(content).not.toContain('Surprise');
  });

  test('WRK-13 AK2, SVE-05 AK2: with the dialog closed before the file is there should not save what is hidden meanwhile', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    await insertNotes(other, 'Ladder', 'Paint');
    const letPeopleCome = await hold(other, '**/people');
    await (await inBoardMenu(other, 'Export …', { within: 'Export and files' })).click();
    const exporting = other.getByRole('dialog', { name: 'Export board' });
    // With a frame on the board, its frames are what a document would take.
    await exporting.getByRole('radio', { name: 'Whole board' }).click();
    await exporting.getByRole('radio', { name: 'Table (CSV)' }).click();
    const saved = other.waitForEvent('download');
    await exporting.getByRole('button', { name: 'Download' }).click();
    await expect(exporting).toHaveCount(0);
    await expect(other.getByText('Creating the file')).toBeVisible();

    await hideFrame(host);
    await expect(note(other)).toHaveCount(0);
    letPeopleCome();

    const content = await readFile(await (await saved).path(), 'utf8');
    expect(content).toContain('Ladder');
    expect(content).not.toContain('Surprise');
  });

  test('WRK-13 AK2, SVE-07 AK2: with a board file under way should leave out what is hidden meanwhile', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    const worker = /\/files\.worker[^/]*\.js/;
    const letWorkerCome = await hold(other, worker);
    const item = 'Save or insert a board file …';
    await (await inBoardMenu(other, item, { within: 'Export and files' })).click();
    const files = other.getByRole('dialog', { name: 'Board as a file' });
    const saved = other.waitForEvent('download');
    const asked = other.waitForRequest(worker);
    await files.getByRole('button', { name: 'Save file' }).click();
    await asked;

    await hideFrame(host);
    await expect(note(other)).toHaveCount(0);
    letWorkerCome();

    const content = await readFile(await (await saved).path(), 'utf8');
    expect(content).toContain('Later');
    expect(content).not.toContain('Surprise');
  });

  test('WRK-13 AK2, WRK-11 AK1: with the page loaded again should show nothing hidden before it knows whether somebody presents', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await prepared(signIn, baseURL);
    await hideFrame(host);
    const { promise: isWanted, resolve: letWorkshopCome } = Promise.withResolvers<undefined>();
    await host.routeWebSocket('**/live', (socket) => {
      const server = socket.connectToServer();
      server.onMessage(async (message) => {
        if (message.toString().startsWith('{"type":"workshop"')) await isWanted;
        socket.send(message);
      });
    });
    const answered = host.waitForResponse(/\/withheld$/);

    await host.reload();
    await (await answered).finished();
    await host.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve();
            });
          });
        }),
    );

    await expect(objectOn(host, /^Frame: Later/)).toBeVisible();
    await expect(sign(host)).toHaveCount(0);
    expect(await noteColour(host)).toBeLessThan(20);
    letWorkshopCome(undefined);
    await expect(sign(host)).toBeVisible();
    await expect.poll(() => noteColour(host)).toBeGreaterThan(40);
  });

  test('WRK-13 AK2, SVE-03 AK2: with a version open and no right to facilitate should lose what is hidden meanwhile, and close with the access', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await prepared(signIn, baseURL);
    const board = new URL(other.url()).pathname.split('/').at(-1) ?? '';
    const headers = { origin: baseURL ?? '' };
    const named = await host.request.put(`/api/boards/${board}/workshop/facilitators`, {
      data: { mode: 'named', named: [] },
      headers,
    });
    expect(named.ok()).toBe(true);
    await (await inBoardMenu(other, 'Versions', { within: 'Versions and history' })).click();
    const list = other.getByRole('complementary', { name: 'Versions' });
    await list.getByRole('textbox', { name: 'Name of the version' }).fill('Before');
    await list.getByRole('button', { name: 'Save version' }).click();
    await list.getByRole('button', { name: /^Before/ }).click();
    const version = other.getByRole('dialog', { name: /^Version from/ });
    await expect(version.getByRole('group', { name: /Surprise/ })).toBeVisible();
    const again = other.waitForResponse((answer) =>
      /\/versions\/[^/]+$/.test(new URL(answer.url()).pathname),
    );

    await hideFrame(host);

    await expect(closedFrame(other)).toBeVisible();
    await expect(version.getByRole('group', { name: /Surprise/ })).toHaveCount(0);
    expect(await (await again).text()).not.toContain('Surprise');
    await expect(version.getByRole('application')).toBeVisible();
    await expect(version.getByRole('group', { name: /Surprise/ })).toHaveCount(0);

    const aylin = await idOf(other.context());
    await host.request.delete(`/api/boards/${board}/access/${aylin}`, { headers });

    await expect(version).toHaveCount(0);
    await expect(other.getByRole('alertdialog')).toBeFocused();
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
