import { expect, type Locator, type Page } from '@playwright/test';
import enTexts from '../../../apps/web/i18n/locales/en.json' with { type: 'json' };

export const { settings: texts } = enTexts;

export async function openMySpace(page: Page): Promise<void> {
  await page.getByRole('button', { name: /settings/ }).click();
  await page.getByRole('button', { name: 'My settings' }).click();
  await expect(page.getByRole('dialog', { name: 'My settings' })).toBeVisible();
}

/** Clicks what people see, because the radio button itself only exists for screen readers. */
export async function choose(page: Page, option: string): Promise<void> {
  await page
    .locator('[data-slot=item]')
    .filter({ hasText: new RegExp(`^${option}$`) })
    .click();
}

export const schemeOf = (page: Page): Locator =>
  page.getByRole('radiogroup', { name: 'Colour scheme' });

export const dialogOf = (page: Page): Locator => page.getByRole('dialog', { name: 'My settings' });

/** Every setting that changes how the board looks, with a value other than the initial one. */
export const looks = [
  ['Colour scheme', 'Dark'],
  // Shows only as long as the toolbar leaves both sides free.
  ['Hand you use', 'Left'],
  ['Place of the toolbar', 'Left'],
  ['Size of the toolbar', 'Large'],
  ['Names of the tools', 'Always'],
  ['3D notes', 'On'],
] as const;

/** The row of a command in the list of shortcuts. The list of tools has rows of the same name. */
export function shortcutOf(page: Page, command: string): Locator {
  const change = page.getByRole('button', { name: `Change the shortcut for “${command}”` });
  return page.getByRole('listitem').filter({ has: change });
}

export async function changeShortcut(page: Page, command: string, keys: string): Promise<void> {
  await page.getByRole('radio', { name: 'Expert' }).click();
  await page.getByRole('button', { name: 'Change shortcuts' }).click();
  await page.getByRole('button', { name: `Change the shortcut for “${command}”` }).click();
  await expect(page.getByRole('button', { name: 'Press the new keys' })).toBeFocused();
  await page.keyboard.press(keys);
}

export const extras = ['Larger text', 'Stronger contrast', 'Larger buttons and fields'] as const;

/** What the extras change, measured at the link to the search and at the soft text. */
export function measure(page: Page): Promise<{ text: number; target: number; soft: string }> {
  return page.evaluate(() => {
    const style = getComputedStyle(document.body);
    const search = document.querySelector('a[href="/search"]');
    if (search === null) throw new Error('The page has no search');
    return {
      text: Number.parseFloat(style.fontSize),
      target: search.getBoundingClientRect().height,
      soft: style.getPropertyValue('--zk-color-ink-soft').trim(),
    };
  });
}
