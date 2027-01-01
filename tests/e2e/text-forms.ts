import { expect, type Locator, type Page } from '@playwright/test';
import { leaveFirstNote, openBoardPage, writingField } from './board-page.ts';
import { createBoard, switchPlugin, test as base } from './real-server.ts';

interface Opened {
  readonly id: string;
  readonly page: Page;
  readonly switchOff: () => Promise<void>;
}

export const test = base.extend<{
  /** An empty board on which documents can show Markdown. */
  readonly board: Opened;
}>({
  board: async ({ signIn, baseURL }, use) => {
    const mira = await signIn('mira');
    const switchOff = (): Promise<void> => switchPlugin(mira, baseURL, 'markdown', false);
    await switchPlugin(mira, baseURL, 'markdown', true);
    const id = await createBoard(mira, baseURL, 'Minutes');
    const page = await openBoardPage(mira, id);
    await leaveFirstNote(page);
    await use({ id, page, switchOff });
    await switchOff();
  },
});

export const INVISIBLE = 'rgba(0, 0, 0, 0)';

/** Only a selected text has it for screen readers. */
export const heading = (page: Page, name = 'Party'): Locator =>
  page.getByRole('heading', { name, exact: true });

export async function writeText(page: Page): Promise<void> {
  await page.keyboard.press('t');
  await page.mouse.click(500, 250);
  await page.keyboard.type('# Party');
  await page.keyboard.press('Escape');
  await expect(writingField(page)).toHaveCount(0);
}

/** It is in Markdown from the start. */
export async function writeDocument(page: Page, text = '# Party'): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Document', exact: true }).click();
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(writingField(page)).toHaveCount(0);
}

/** Says how the document is shown, and opens the list. */
export const formButton = (page: Page): Locator => page.getByRole('button', { name: /^Shown as/ });

/** An entry of the open list. */
export const formEntry = (page: Page, name: 'Code' | 'Markdown' | 'Text'): Locator =>
  page.getByRole('group', { name: 'Shown as' }).getByRole('button', { name, exact: true });

export async function chooseForm(page: Page, name: 'Code' | 'Markdown' | 'Text'): Promise<void> {
  await formButton(page).click();
  await formEntry(page, name).click();
  await expect(formButton(page)).toHaveAccessibleName(`Shown as: ${name}`);
  await expect(formButton(page)).toHaveText(name);
}
