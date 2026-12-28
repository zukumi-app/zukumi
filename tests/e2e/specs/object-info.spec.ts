import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  clickObject,
  networkOf,
  objectOn,
  openBoardPage,
  openBoardSettings,
  showBoard,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { numberIn, textIn } from '../answers.ts';

const recording = (page: Page): Locator =>
  page.getByRole('switch', { name: 'Record who creates and changes objects' });
const entry = (page: Page): Locator => page.getByRole('menuitem', { name: 'Info', exact: true });

async function turnOn(owner: BrowserContext, baseURL: string | undefined, board: string) {
  const details = await owner.request.get(`/api/boards/${board}`);
  const version = await numberIn(details, 'version');
  const response = await owner.request.patch(`/api/boards/${board}`, {
    data: { recordsChanges: true },
    headers: { origin: baseURL ?? '', 'if-match': `"${String(version)}"` },
  });
  expect(response.ok()).toBe(true);
}

if (needsServer) {
  test('BRD-09 AK4: with the switch moved should say what is stored and who sees it before anything changes', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Plans'));
    const settings = await openBoardSettings(page);

    await recording(page).click();

    const question = settings.getByRole('group', { name: /^From now on Zukumi stores/ });
    await expect(question).toContainText('Everyone on this board except guests can see it');
    await expect(recording(page)).not.toBeChecked();
    await expectAccessible(page);
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(question).toHaveCount(0);
    await expect(recording(page)).not.toBeChecked();
    await recording(page).click();
    await question.getByRole('button', { name: 'Turn on' }).click();
    await expect(recording(page)).toBeChecked();
    await recording(page).click();
    await expect(settings.getByText(/will be deleted at once/)).toBeVisible();
    await settings.getByRole('button', { name: 'Turn off and delete' }).click();
    await expect(recording(page)).not.toBeChecked();
  });

  test('OBJ-15 AK1: with the keyboard should tell who has created and changed a note, and return to it with Escape', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Plans');
    await turnOn(mira, baseURL, board);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    await clickObject(page, /: Paint\b/);
    await page.keyboard.press('Shift+F10');

    await entry(page).focus();
    await page.keyboard.press('Enter');

    const panel = page.getByRole('dialog', { name: 'Info' });
    await expect(panel).toContainText(/Created by Mira Sandhoff on .*\d{4}.*\d{1,2}:\d{2}/);
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(page.locator('[role=group][aria-current=true]')).toHaveCount(1);
  });

  test('OBJ-15 AK1, AK2: with a note moved and duplicated by somebody else should tell both about the note, and that person about the copy', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = await Promise.all([signIn('mira'), signIn('jonas')]);
    const board = await createBoard(mira, baseURL, 'Plans', jonas);
    await turnOn(mira, baseURL, board);
    await writeNotes(await openBoardPage(mira, board), 'Paint');
    const page = await openBoardPage(jonas, board);
    const panel = page.getByRole('dialog', { name: 'Info' });
    await clickObject(page, /: Paint\b/);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+F10');

    await entry(page).click();

    await expect(panel).toContainText('Created by Mira Sandhoff on');
    await expect(panel).toContainText(/Last changed by Jonas Perlich on .*\d{4}.*\d{1,2}:\d{2}/);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+d');
    await expect(objectOn(page, /: Paint\b/)).toHaveCount(2);
    await page.keyboard.press('Shift+F10');
    await entry(page).click();
    await expect(panel).toContainText('Created by Jonas Perlich on');
  });

  test('OBJ-15 AK1: with an own change still on its way over a slow connection should wait for it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = await Promise.all([signIn('mira'), signIn('jonas')]);
    const board = await createBoard(mira, baseURL, 'Plans', jonas);
    await turnOn(mira, baseURL, board);
    await writeNotes(await openBoardPage(mira, board), 'Paint');
    await jonas.routeWebSocket(/\/live/, (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((message) => {
        setTimeout(() => {
          server.send(message);
        }, 700);
      });
    });
    const page = await openBoardPage(jonas, board);
    await clickObject(page, /: Paint\b/);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+F10');

    await entry(page).click();

    await expect(page.getByRole('dialog', { name: 'Info' })).toContainText(
      'Last changed by Jonas Perlich on',
    );
  });

  test('OBJ-15 AK1: with the connection lost and back again should replace the failure with the answer', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Plans');
    await turnOn(mira, baseURL, board);
    const page = await mira.newPage();
    const network = await networkOf(page);
    await showBoard(page, board);
    await writeNotes(page, 'Paint');
    await clickObject(page, /: Paint\b/);
    const panel = page.getByRole('dialog', { name: 'Info' });
    await page.route('**/info', (route) => route.abort());
    network.cut();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+F10');
    await entry(page).click();
    // The page only calls itself offline after some seconds.
    await expect(panel).toContainText('There is no connection to the server.', { timeout: 10_000 });

    await page.unroute('**/info');
    network.restore();

    await expect(panel).toContainText('Last changed by Mira Sandhoff on', { timeout: 20_000 });
    await expect(panel).not.toContainText('There is no connection to the server.');
  });

  test('OBJ-15 AK1: with a note from a template should say so, and who has changed it since', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const source = await createBoard(mira, baseURL, 'Plans');
    await writeNotes(await openBoardPage(mira, source), 'Paint');
    // The template is made of what the server has by then.
    await expect
      .poll(async () => (await mira.request.get(`/api/boards/${source}/document`)).text())
      .toContain('Paint');
    const headers = () => ({
      origin: baseURL ?? '',
      'idempotency-key': crypto.randomUUID(),
    });
    const saved = await mira.request.post('/api/own-templates', {
      data: { board: source, frame: null, name: 'Painting', audience: { type: 'personal' } },
      headers: headers(),
    });
    expect(saved.status()).toBe(201);
    const template = await textIn(saved, 'id');
    const board = await createBoard(mira, baseURL, 'Next time');
    await mira.request.post(`/api/boards/${board}/own-templates/${template}`, {
      headers: headers(),
    });
    await turnOn(mira, baseURL, board);
    const page = await openBoardPage(mira, board);
    const panel = page.getByRole('dialog', { name: 'Info' });
    await clickObject(page, /: Paint\b/);
    await page.keyboard.press('Shift+F10');

    await entry(page).click();

    await expect(panel).toHaveText('From a template.');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+F10');
    await entry(page).click();
    await expect(panel).toContainText(/^From a template\.Last changed by Mira Sandhoff on /);
  });

  test('BRD-09 AK4: with a new board should not offer it', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Plans'));
    await writeNotes(page, 'Paint');
    await clickObject(page, /: Paint\b/);

    await page.keyboard.press('Shift+F10');

    await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
    await expect(entry(page)).toHaveCount(0);
  });

  test('OBJ-15 AK4: with a guest on the board should not offer it', async ({ signIn, baseURL }) => {
    const [mira, lotte] = await Promise.all([signIn('mira'), signIn('lotte')]);
    const board = await createBoard(mira, baseURL, 'Plans', lotte);
    await turnOn(mira, baseURL, board);
    const page = await openBoardPage(lotte, board);
    await writeNotes(page, 'Paint');
    await clickObject(page, /: Paint\b/);

    await page.keyboard.press('Shift+F10');

    await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
    await expect(entry(page)).toHaveCount(0);
  });
}
