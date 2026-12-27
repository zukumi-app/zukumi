import { expect, type Locator, type Page } from '@playwright/test';
import { expectAccessible, overflow, test } from '../fixtures.ts';
import { board } from '../mock-api.ts';
import texts from '../../../apps/web/i18n/locales/en/settings.json' with { type: 'json' };
import { settingKeys, settings } from '../../../packages/model/src/settings/index.ts';

async function openMySpace(page: Page): Promise<void> {
  await page.getByRole('button', { name: /settings/ }).click();
  await page.getByRole('button', { name: 'My settings' }).click();
  await expect(page.getByRole('dialog', { name: 'My settings' })).toBeVisible();
}

/** Clicks what people see, because the radio button itself only exists for screen readers. */
async function choose(page: Page, option: string): Promise<void> {
  await page
    .locator('[data-slot=item]')
    .filter({ hasText: new RegExp(`^${option}$`) })
    .click();
}

const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'My settings' });

test('PER-01 AK1: with the person menu should open and give the focus back when closed', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);

  await quietPage.keyboard.press('Escape');

  await expect(dialogOf(quietPage)).toHaveCount(0);
  await expect(quietPage.getByRole('button', { name: /settings/ })).toBeFocused();
});

test('PER-03 AK2: with a lower level should keep a hidden choice and say that it still applies', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);
  await quietPage.getByRole('radio', { name: 'Advanced' }).click();
  await quietPage.getByRole('switch', { name: 'Play a sound when the timer ends' }).click();

  await quietPage.getByRole('radio', { name: /^Simple/ }).click();

  await expect(quietPage.getByRole('switch', { name: 'Play a sound' })).toHaveCount(0);
  await expect(
    quietPage.getByText('it still applies: Play a sound when the timer ends'),
  ).toBeVisible();
});

test('PER-03 AK4: with a search should find a setting of another level and name the level', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);

  await quietPage.getByRole('searchbox', { name: 'Search settings' }).fill('arrow keys');

  await expect(quietPage.getByText('1 setting found')).toBeVisible();
  await expect(quietPage.getByRole('spinbutton', { name: 'Step of the arrow keys' })).toBeVisible();
  await expect(quietPage.getByText('From level Expert')).toBeVisible();
});

test('PER-01 AK2: with a change undone should show the former value', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);
  await choose(quietPage, 'Dark');
  await expect(quietPage.locator('html')).toHaveClass(/dark/);

  await quietPage.getByRole('button', { name: 'Undo', exact: true }).click();

  await expect(quietPage.getByRole('radio', { name: 'Same as device' })).toBeChecked();
});

/** Every setting that changes how the board looks, with a value other than the initial one. */
const looks = [
  ['Colour scheme', 'Dark'],
  // Shows only as long as the toolbar leaves both sides free.
  ['Hand you use', 'Left'],
  ['Place of the toolbar', 'Left'],
  ['Size of the toolbar', 'Large'],
  ['Names of the tools', 'Always'],
  ['3D notes', 'On'],
] as const;

test('PER-01 AK2: with any change to the look of the board should show it in the small picture at once', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.setViewportSize({ width: 1240, height: 860 });
  await quietPage.goto('/');
  await openMySpace(quietPage);
  await quietPage.getByRole('radio', { name: 'Expert' }).click();
  const preview = dialogOf(quietPage).locator('.overview > [aria-hidden=true]');
  const picture = () => preview.screenshot({ animations: 'disabled' });

  for (const [setting, option] of looks) {
    const before = await picture();
    const choices = quietPage.getByRole('radiogroup', { name: setting });
    await choices
      .locator('[data-slot=item]')
      .filter({ hasText: new RegExp(`^${option}$`) })
      .click();
    await expect.poll(async () => (await picture()).equals(before), setting).toBe(false);
  }
  for (const setting of [
    'Hide the toolbar while it is not needed',
    'Show the pointers of others',
  ]) {
    const before = await picture();
    await quietPage.getByRole('switch', { name: setting }).click();
    await expect.poll(async () => (await picture()).equals(before), setting).toBe(false);
  }
  const before = await picture();
  await quietPage.getByRole('button', { name: 'Present', exact: true }).click();
  await expect.poll(async () => (await picture()).equals(before), 'tools').toBe(false);
});

test('PER-01 AK2: with everything reset should return to the start, and back with one step', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);
  await choose(quietPage, 'Dark');
  await choose(quietPage, 'Zooms');
  await quietPage.getByRole('switch', { name: 'Show my pointer to others' }).click();

  await quietPage.getByRole('button', { name: 'Reset everything' }).click();

  await expect(quietPage.getByRole('radio', { name: 'Same as device' })).toBeChecked();
  await expect(quietPage.getByRole('radio', { name: 'Moves the view' })).toBeChecked();
  await expect(quietPage.getByRole('switch', { name: 'Show my pointer to others' })).toBeChecked();
  await expect(quietPage.getByRole('button', { name: 'Reset everything' })).toBeDisabled();
  await quietPage.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(quietPage.getByRole('radio', { name: 'Zooms' })).toBeChecked();
  await expect(quietPage.locator('html')).toHaveClass(/dark/);
});

for (const level of ['Simple', 'Advanced', 'Expert']) {
  test(`PER-09 AK1: with the level ${level} should offer the language and switch at once`, async ({
    quietPage,
    api,
  }) => {
    api.boards(board(1));
    await quietPage.goto('/');
    await openMySpace(quietPage);
    await quietPage.getByRole('radio', { name: new RegExp(`^${level}`) }).click();
    const languages = quietPage.getByRole('radiogroup', { name: 'Language', exact: true });

    await languages
      .locator('[data-slot=item]')
      .filter({ hasText: /^Deutsch$/ })
      .click();

    await expect(quietPage.locator('html')).toHaveAttribute('lang', 'de');
    await expect(quietPage.getByRole('dialog', { name: 'Meine Einstellungen' })).toBeVisible();
  });
}

test('PER-07 AK1: with the highest level should show every setting with the control it describes', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);

  await quietPage.getByRole('radio', { name: 'Expert' }).click();

  await expect(quietPage.getByRole('spinbutton')).toBeVisible();
  for (const key of settingKeys) {
    const { label } = texts.settings[key];
    // These controls consist of several parts, so their first button or box stands for them.
    const { control } = settings[key];
    const shown = {
      switch: quietPage.getByRole('switch', { name: label }),
      choice: quietPage.getByRole('radiogroup', { name: label, exact: true }),
      language: quietPage.getByRole('radiogroup', { name: label, exact: true }),
      number: quietPage.getByRole('spinbutton', { name: label }),
      tools: quietPage.getByRole('checkbox', { name: 'Select' }),
      toolsets: quietPage.getByRole('textbox', { name: 'Save the present tools as' }),
      shortcuts: quietPage.getByRole('button', { name: 'Change shortcuts' }),
    }[control];
    await expect(shown, key).toBeVisible();
  }
});

test('PER-01 AK2: with a section reset should leave the other sections alone', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);
  await choose(quietPage, 'Zooms');
  await quietPage.getByRole('switch', { name: 'Show my pointer to others' }).click();

  await quietPage.getByRole('button', { name: 'Reset “Mouse and keyboard”' }).click();

  await expect(quietPage.getByRole('radio', { name: 'Moves the view' })).toBeChecked();
  await expect(
    quietPage.getByRole('switch', { name: 'Show my pointer to others' }),
  ).not.toBeChecked();
});

/** The row of a command in the list of shortcuts. The list of tools has rows of the same name. */
function shortcutOf(page: Page, command: string): Locator {
  const change = page.getByRole('button', { name: `Change the shortcut for “${command}”` });
  return page.getByRole('listitem').filter({ has: change });
}

async function changeShortcut(page: Page, command: string, keys: string): Promise<void> {
  await page.getByRole('radio', { name: 'Expert' }).click();
  await page.getByRole('button', { name: 'Change shortcuts' }).click();
  await page.getByRole('button', { name: `Change the shortcut for “${command}”` }).click();
  await expect(page.getByRole('button', { name: 'Press the new keys' })).toBeFocused();
  await page.keyboard.press(keys);
}

test('PER-05 AK1: with free keys pressed should show them for the command', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);

  await changeShortcut(quietPage, 'Note', 'j');

  const note = shortcutOf(quietPage, 'Note');
  await expect(note.locator('kbd')).toHaveText('J');
  await expect(note.getByRole('button')).toBeFocused();
});

test('PER-05 AK1: with keys of another command should name it and hand them over on request', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);
  await changeShortcut(quietPage, 'Note', 't');
  await expect(quietPage.getByRole('alert')).toContainText('These keys belong to “Text”');

  await quietPage.getByRole('button', { name: 'Use them anyway' }).click();

  await expect(shortcutOf(quietPage, 'Note').locator('kbd')).toHaveText('T');
  await expect(shortcutOf(quietPage, 'Text')).toContainText('None');
});

test('PER-05 AK1: with keys of the browser should refuse them and stay open', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);

  await changeShortcut(quietPage, 'Note', 'F5');

  await expect(quietPage.getByRole('alert')).toContainText('The browser uses these keys');
  await expect(quietPage.getByRole('button', { name: 'Press the new keys' })).toBeVisible();
});

test('PER-03, NOT-14 AK1: with the simple level should offer 3D notes with a switch of two values', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);
  const paper = quietPage.getByRole('radiogroup', { name: '3D notes' });

  await paper.locator('[data-slot=item]').filter({ hasText: /^On$/ }).click();

  await expect(paper.getByRole('radio', { name: 'On' })).toBeChecked();
});

test('PER-01 AK2: with the last setting scrolled into view should still show the level', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.setViewportSize({ width: 1240, height: 860 });
  await quietPage.goto('/');
  await openMySpace(quietPage);
  await quietPage.getByRole('radio', { name: 'Expert' }).click();

  await quietPage.getByRole('button', { name: 'Reset everything' }).scrollIntoViewIfNeeded();

  await expect(quietPage.getByRole('radio', { name: /^Simple/ })).toBeInViewport();
  await expect(quietPage.getByRole('radio', { name: 'Expert' })).toBeInViewport();
});

test('PER-04 AK1: with the present tools saved under a name should offer them again', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);
  await quietPage.getByRole('radio', { name: 'Expert' }).click();
  await quietPage.getByRole('button', { name: 'Present', exact: true }).click();
  await quietPage.getByRole('textbox', { name: 'Save the present tools as' }).fill('Review');

  await quietPage.getByRole('button', { name: 'Save', exact: true }).click();

  await expect(quietPage.getByRole('button', { name: 'Review', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('PER-03: with a tool moved forward should keep it chosen in the new order', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);
  await quietPage.getByRole('radio', { name: 'Advanced' }).click();

  await quietPage.getByRole('button', { name: 'Move Text forward' }).click();

  const names = await quietPage
    .getByRole('listitem')
    .filter({ has: quietPage.getByRole('checkbox') })
    .allInnerTexts();
  const place = (name: string) => names.findIndex((text) => text.startsWith(name));
  expect(place('Text')).toBeLessThan(place('Note'));
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`BAR-08 AK1: with every setting shown in the ${colorScheme} scheme should have no violation`, async ({
    quietPage,
    api,
  }) => {
    api.boards(board(1));
    await quietPage.emulateMedia({ colorScheme });
    await quietPage.goto('/');
    await openMySpace(quietPage);

    await quietPage.getByRole('radio', { name: 'Expert' }).click();

    await expect(quietPage.getByRole('spinbutton')).toBeVisible();
    await expectAccessible(quietPage);
  });
}

test('PER-02 AK4: with 390 px should show every setting without scrolling sideways', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.setViewportSize({ width: 390, height: 780 });
  await quietPage.goto('/');
  await openMySpace(quietPage);

  await quietPage.getByRole('radio', { name: 'Expert' }).click();

  const body = quietPage.getByRole('dialog').locator('[data-slot=body]');
  expect(await body.evaluate((part) => part.scrollWidth - part.clientWidth)).toBe(0);
  expect(await overflow(quietPage)).toBe(0);
});
