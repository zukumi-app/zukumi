import { expect } from '@playwright/test';
import {
  centerOf,
  chooseWithin,
  clickObject,
  inBoardMenu,
  objectOn,
  openBoardPage,
  pasteInto,
  writingField,
} from '../board-page.ts';
import { needsServer } from '../stack.ts';
import {
  chooseForm,
  formButton,
  formEntry,
  heading,
  INVISIBLE,
  test,
  writeDocument,
  writeText,
} from '../text-forms.ts';

if (needsServer) {
  test('with Markdown chosen for a document should show a heading in place of its sign', async ({
    board: { page },
  }) => {
    await writeDocument(page);
    await chooseForm(page, 'Text');
    await expect(heading(page)).toHaveCount(0);

    await chooseForm(page, 'Markdown');

    await expect(heading(page)).toBeAttached();
  });

  test('with a text field should offer no other form, neither selected nor while writing', async ({
    board: { page },
  }) => {
    await writeText(page);

    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    await expect(formButton(page)).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Bold' })).toBeVisible();
    await expect(formButton(page)).toHaveCount(0);
  });

  test('with a document in Markdown should show its signs to whoever writes in it', async ({
    board: { page },
  }) => {
    await writeDocument(page);
    await expect(heading(page)).toBeAttached();

    await page.getByRole('button', { name: 'Write', exact: true }).click();

    await expect(writingField(page)).toHaveText('# Party');
  });

  test('with a document in Markdown selected should show the result until somebody types', async ({
    board: { page },
  }) => {
    await writeDocument(page);
    await expect(heading(page)).toBeAttached();
    await page.keyboard.press('Escape');
    await clickObject(page, /^Text: Party/);
    await expect(page.locator('[data-waiting]')).toBeFocused();
    await expect(page.locator('[data-waiting]')).toHaveCSS('color', INVISIBLE);

    await page.keyboard.type('!');

    await expect(writingField(page)).toHaveText('# Party!');
    await expect(writingField(page)).not.toHaveCSS('color', INVISIBLE);
  });

  test('with words of the result pressed twice should go on writing at these words', async ({
    board: { page },
  }) => {
    // Markdown leaves out empty lines, so the last words move up by ten.
    await writeDocument(page, `# Party${'\n'.repeat(12)}Bring a cake`);
    await expect(heading(page)).toBeAttached();
    const box = await objectOn(page, /^Text: Party/).boundingBox();
    if (box === null) throw new Error('There is no text');

    // Next to the edge, below the last words, and away from the handles.
    await page.mouse.dblclick(box.x + box.width - 12, box.y + box.height * 0.65);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('!');

    await expect(writingField(page)).toHaveText(/Bring a cake!$/);
  });

  test('with another form chosen while writing should go on at the same place, signs and all', async ({
    board: { page },
  }) => {
    await writeDocument(page);
    await chooseForm(page, 'Text');
    await page.keyboard.press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.press('End');
    for (let step = 0; step < 2; step += 1) await page.keyboard.press('Shift+ArrowLeft');

    await chooseForm(page, 'Markdown');

    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('ade');
    await expect(writingField(page)).toHaveText('# Parade');
    // Choosing it once more is no reason to stop.
    await chooseForm(page, 'Markdown');
    await page.keyboard.type('s');
    await expect(writingField(page)).toHaveText('# Parades');
    await chooseForm(page, 'Text');
    await expect(page.getByRole('button', { name: 'Bold' })).toBeVisible();
    await expect(writingField(page)).toBeFocused();
  });

  test('with only the keyboard should reach the other form and go on writing', async ({
    board: { page },
  }) => {
    await writeDocument(page);
    await page.getByRole('button', { name: 'Write', exact: true }).click();
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.press('F6');
    await expect(formButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await expect(formEntry(page, 'Text')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(formButton(page)).toHaveText('Text');

    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('s');
    await expect(writingField(page)).toHaveText('# Partys');
  });

  test('with another form chosen on a phone should leave the keyboard open and then show the result', async ({
    board: { id, page: desk },
    baseURL,
    browser,
  }) => {
    await writeDocument(desk);
    await chooseForm(desk, 'Text');
    const phone = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      isMobile: true,
      locale: 'en-GB',
      storageState: await desk.context().storageState(),
      viewport: { width: 390, height: 844 },
    });
    const page = await openBoardPage(phone, id);
    const { x, y } = await centerOf(objectOn(page, /Party/));
    await page.touchscreen.tap(x, y);
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    await page.touchscreen.tap(x, y);
    await expect(writingField(page)).toBeFocused();

    await formButton(page).tap();
    await formEntry(page, 'Markdown').tap();

    await expect(formButton(page)).toHaveText('Markdown');
    await expect(writingField(page)).toBeFocused();
    await expect(writingField(page)).toHaveText('# Party');
    await page.getByRole('button', { name: 'Done', exact: true }).tap();
    await expect(heading(page)).toBeAttached();
    // The end of the bar covers whatever has no room.
    const isOnTop = (button: Element): boolean => {
      const { right, top, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(right - 2, top + height / 2));
    };
    const write = page.getByRole('button', { name: 'Write', exact: true });
    await expect.poll(() => write.evaluate(isOnTop)).toBe(true);
    await phone.close();
  });

  for (const [origin, plain, html, written] of [
    ['a program that gives no characters', '', '<ul><li>Cake</li></ul>', '- Cake'],
    [
      'another text',
      'Shop',
      '<p data-zukumi-text data-pm-slice="1 1 []"><a href="https://example.org">Shop</a></p>',
      '[Shop](https://example.org)',
    ],
    ['another program', '# Shop', '<h1 data-pm-slice="1 1 []">Shop</h1>', '# Shop'],
  ] as const) {
    test(`with words pasted from ${origin} should write the signs they need`, async ({
      board: { page },
    }) => {
      await writeDocument(page);
      await page.getByRole('button', { name: 'Write', exact: true }).click();
      await expect(writingField(page)).toBeFocused();

      await pasteInto(page, plain, html);

      await expect(writingField(page)).toContainText(written);
    });
  }

  test('with a document inserted should be open for writing and then show the result', async ({
    board: { page },
  }) => {
    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.getByRole('button', { name: 'Document', exact: true }).click();
    await expect(writingField(page)).toBeFocused();
    // The bar for phones has the same line, but is hidden here.
    await expect(page.getByText('# Heading').filter({ visible: true })).toHaveCount(1);
    await page.keyboard.type('# Party');
    await expect(page.getByText('# Heading')).toHaveCount(0);

    await page.keyboard.press('Escape');

    await expect(heading(page)).toBeAttached();
  });

  test('BRD-06 AK3, WRK-14 AK1: with a document in a template should keep its form when it is used and when the notes are cleared', async ({
    board: { page },
  }) => {
    await page.keyboard.press('n');
    await page.mouse.click(300, 250);
    await page.keyboard.type('Bread');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.getByRole('button', { name: 'Document', exact: true }).click();
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('# Party');
    await page.keyboard.press('Escape');
    const name = `Minutes ${crypto.randomUUID().slice(0, 8)}`;
    await (await inBoardMenu(page, 'Save as template', { within: 'Export and files' })).click();
    const saving = page.getByRole('dialog', { name: 'Save as template' });
    await saving.getByRole('textbox', { name: 'Name' }).fill(name);
    await saving.getByRole('button', { name: 'Save template' }).click();
    await expect(page.getByText(`Template “${name}” saved.`)).toBeVisible();
    await page.goto('/');
    await page.getByRole('button', { name: 'Start from a template' }).click();
    const templates = page.getByRole('dialog', { name: 'Templates' });
    await templates.getByRole('button', { name: 'Saved' }).click();
    await templates.getByRole('listitem').getByRole('button', { name }).first().click();
    await templates.getByRole('button', { name: 'Use template' }).click();
    await expect(page).toHaveURL(/\/boards\//);
    await clickObject(page, /Party/);
    await expect(heading(page)).toBeAttached();

    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Shift+F10');
    await chooseWithin(page, 'Edit', 'Clear contents …');
    const question = page.getByRole('dialog', { name: 'Clear the contents of 1 object?' });
    await question.getByRole('button', { name: 'Clear contents' }).click();

    await expect(objectOn(page, /Bread/)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await clickObject(page, /Party/);
    await expect(heading(page)).toBeAttached();
  });

  test('with the plugin switched off should show the signs again and offer no document', async ({
    board: { page, switchOff },
  }) => {
    await writeDocument(page);
    await expect(heading(page)).toBeAttached();

    await switchOff();

    await expect(heading(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Insert more' }).click();
    await expect(page.getByRole('button', { name: 'Table', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Document', exact: true })).toHaveCount(0);
  });
}
