import { expect } from '@playwright/test';
import { leaveFirstNote, openBoardPage, writingField } from '../board-page.ts';
import { createBoard, switchPlugin, test as base } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { chooseForm, formButton, formEntry, writeDocument } from '../text-forms.ts';

const test = base.extend<{ readonly plugin: undefined }>({
  plugin: [
    async ({ signIn, baseURL }, use) => {
      const mira = await signIn('mira');
      await switchPlugin(mira, baseURL, 'code', true);
      await use(undefined);
      await switchPlugin(mira, baseURL, 'code', false);
    },
    { auto: true },
  ],
});

if (needsServer) {
  test('with a document shown as code should offer its language and write in letters of equal width', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Programs'));
    await leaveFirstNote(page);
    await writeDocument(page, 'const cake = 2;');

    await chooseForm(page, 'Code');
    // From one open list a single click leads to the other.
    await formButton(page).click();
    await expect(formEntry(page, 'Code')).toBeVisible();
    await page.getByRole('button', { name: 'Programming language: Automatic' }).click();
    await expect(formEntry(page, 'Code')).toHaveCount(0);
    const languages = page.getByRole('group', { name: 'Programming language' });
    await expect(languages.getByRole('button', { pressed: true })).toHaveText(
      /Automatic\s*JavaScript, TypeScript/,
    );
    await page.keyboard.press('Escape');
    await expect(languages).toHaveCount(0);
    await page.getByRole('button', { name: 'Write', exact: true }).click();

    await expect(writingField(page)).toHaveText('const cake = 2;');
    await expect(writingField(page)).toHaveCSS('font-family', /monospace/);
  });
}
