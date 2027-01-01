import { expect, type Locator, type Page } from '@playwright/test';
import {
  clickObject,
  objectOn,
  openBoardPage,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const newLabel = (page: Page): Locator => page.getByLabel('New label');
const note = (page: Page): Locator => objectOn(page, /^Note, Straw: Lend ladders/);

async function insert(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

async function selectNote(page: Page): Promise<void> {
  await clickObject(page, /^Note/);
}

async function selectCard(page: Page): Promise<void> {
  await insert(page, 'Card');
  await expect(page.getByRole('textbox', { name: /^Card/ })).toBeFocused();
  await page.keyboard.type('Paint the wall');
  await page.keyboard.press('Escape');
}

async function selectCaption(page: Page): Promise<void> {
  await page.keyboard.press('l');
  await page.mouse.move(250, 150);
  await page.mouse.down();
  await page.mouse.move(800, 150, { steps: 8 });
  await page.mouse.up();
  await expect(objectOn(page, /^Connector/)).toHaveCount(1);
  await page.mouse.dblclick(525, 150);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Yes');
  await page.keyboard.press('Escape');
}

async function selectLineWithCaption(page: Page): Promise<void> {
  await selectCaption(page);
  await page.keyboard.press('Escape');
}

async function selectLink(page: Page): Promise<void> {
  await insert(page, 'Link card');
  await page.keyboard.type('https://example.org');
  await page.keyboard.press('Enter');
}

const year = new Date().getFullYear() + 1;

const atOnce = (): Promise<void> => Promise.resolve();

const panels = [
  {
    name: 'the text size',
    ...{ select: selectNote, button: /^Text size/, typed: '24', shown: /^24/ },
    begin: atOnce,
    field: (page: Page) => page.getByRole('textbox', { name: 'Own size' }),
  },
  {
    name: 'the colour',
    ...{ select: selectNote, button: 'Colour', typed: '36c', shown: /^36c/ },
    // The field belongs to the picker, which opens in the same panel.
    begin: (page: Page) => page.getByRole('button', { name: 'Own colour', exact: true }).click(),
    field: (page: Page) => page.getByRole('textbox', { name: 'Colour code' }),
  },
  {
    name: 'the text on a line',
    ...{ select: selectLineWithCaption, button: 'Text on the line', typed: '24', shown: /^24/ },
    begin: atOnce,
    field: (page: Page) => page.getByRole('textbox', { name: 'Own size' }),
  },
  {
    name: 'the size of a single text on a line',
    ...{ select: selectCaption, button: /^Text size/, typed: '24', shown: /^24/ },
    begin: atOnce,
    field: (page: Page) => page.getByRole('textbox', { name: 'Own size' }),
  },
  {
    name: 'the due date',
    ...{ select: selectCard, button: /^Due date/ },
    ...{ typed: `1212${String(year)}`, shown: `${String(year)}-12-12` },
    begin: atOnce,
    field: (page: Page) => page.getByRole('dialog').getByLabel('Due date', { exact: true }),
  },
  {
    name: 'the link',
    ...{ select: selectLink, button: 'Edit link card', typed: 'Shop', shown: /Shop/ },
    begin: atOnce,
    field: (page: Page) => page.getByRole('textbox', { name: 'Title' }),
  },
] as const;

const ways = [
  { way: 'right after opening it', reach: () => Promise.resolve() },
  {
    way: 'after a click into its field',
    reach: (field: Locator) => field.click({ position: { x: 16, y: 10 } }),
  },
] as const;

if (needsServer) {
  test('NOT-08 AK1: with the labels opened should write into the field at once and leave the note alone', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Labels typed', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Lend ladders');
    const other = await openBoardPage(jonas, board);
    await clickObject(page, /^Note/);
    await bar(page).getByRole('button', { name: 'Labels' }).click();
    await expect(newLabel(page)).toBeFocused();
    await page.keyboard.type('Food');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Remove the label “Food”' })).toBeVisible();
    await page.keyboard.press('Escape');

    // The button that removes a label now stands before the field.
    await bar(page).getByRole('button', { name: 'Labels' }).click();
    await expect(newLabel(page)).toBeFocused();
    await newLabel(page).click();
    await page.keyboard.type('Urgent');

    await expect(newLabel(page)).toHaveValue('Urgent');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Remove the label “Urgent”' })).toBeVisible();
    await expect(note(other)).toHaveCount(1);
  });

  test('NOT-08 AK1: with a label removed by a click should go on in the field', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Label removed'));
    await writeNotes(page, 'Lend ladders');
    await clickObject(page, /^Note/);
    await bar(page).getByRole('button', { name: 'Labels' }).click();
    await newLabel(page).click();
    await page.keyboard.type('Food');
    await page.keyboard.press('Enter');

    await page.getByRole('button', { name: 'Remove the label “Food”' }).click();
    await page.keyboard.type('Tools');

    await expect(newLabel(page)).toHaveValue('Tools');
    await expect(note(page)).toHaveCount(1);
  });

  test('with a colour chosen and the panel opened again should take the code typed at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { level: 'advanced' });
    await showBoard(page, await createBoard(mira, baseURL, 'Opened again'));
    await writeNotes(page, 'Lend ladders');
    await clickObject(page, /^Note/);
    const fill = bar(page).getByRole('button', { name: 'Colour', exact: true });
    const code = page.getByRole('textbox', { name: 'Colour code' });
    await fill.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mint' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await fill.click();
    await page.getByRole('button', { name: 'Own colour', exact: true }).click();
    await expect(code).toBeVisible();
    await page.keyboard.type('36c');

    await expect(code).toHaveValue('36c');
    await expect(objectOn(page, /^Note, Mint: Lend ladders/)).toHaveCount(1);
  });

  test('OBJ-14 AK3: with a link asked for while writing should take the address and leave the text alone', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Link in a text'));
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Lend ladders');
    await page.keyboard.press('ControlOrMeta+a');
    await page
      .getByRole('toolbar', { name: 'Text formatting' })
      .getByRole('button', { name: 'Link' })
      .click();
    const address = page.getByRole('textbox', { name: 'Web or e-mail address' });

    await address.click();
    await page.keyboard.type('example.org');

    await expect(address).toHaveValue('example.org');
    await expect(writingField(page)).toHaveText('Lend ladders');
  });

  for (const { name, select, button, begin, field, typed, shown } of panels) {
    for (const { way, reach } of ways) {
      test(`with ${name} opened should take what is typed ${way}`, async ({ signIn, baseURL }) => {
        const mira = await signIn('mira');
        const page = await mira.newPage();
        await ownPreferences(page, { level: 'advanced' });
        await showBoard(page, await createBoard(mira, baseURL, 'Typed in the bar'));
        await writeNotes(page, 'Lend ladders');
        await select(page);
        await bar(page).getByRole('button', { name: button }).click();
        await begin(page);
        await expect(field(page)).toBeVisible();

        await reach(field(page));
        await page.keyboard.type(typed);

        await expect(field(page)).toBeFocused();
        await expect(field(page)).toHaveValue(shown);
        await expect(note(page)).toHaveCount(1);
      });
    }
  }
}
