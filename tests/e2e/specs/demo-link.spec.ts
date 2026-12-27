import { expect } from '@playwright/test';
import { objectOn } from '../board-page.ts';
import { openPage, test } from '../real-server.ts';
import { hasDemoLinks, needsServer } from '../stack.ts';

if (needsServer && hasDemoLinks) {
  test('ZUG-06 AK1, BRD-07 AK2: with the English demo link should join the English demo board', async ({
    openBrowser,
  }) => {
    const page = await openPage(await openBrowser('en-GB'), '/join#demo-en');
    await expect(page.getByRole('heading', { name: 'Winter party in the yard' })).toBeVisible();
    await page.getByLabel('What is your name?').fill('Pia Lindgren');

    await page.getByRole('button', { name: 'Join' }).click();

    await expect(objectOn(page, /Who provides the electricity/)).toBeAttached();
    await expect(page.getByRole('button', { name: /^Pia Lindgren \(guest\)/ })).toBeVisible();
  });

  test('ZUG-06 AK1, BRD-07 AK2: with the German demo link should join the German demo board', async ({
    openBrowser,
  }) => {
    const page = await openPage(await openBrowser('de-DE'), '/join#demo-de');
    await expect(page.getByRole('heading', { name: 'Winterfest im Hof' })).toBeVisible();
    await page.getByLabel('Wie heißen Sie?').fill('Pia Lindgren');

    await page.getByRole('button', { name: 'Mitmachen' }).click();

    await expect(objectOn(page, /Wer stellt den Strom/)).toBeAttached();
    await expect(page.getByRole('button', { name: /^Pia Lindgren \(Gast\)/ })).toBeVisible();
  });
}

if (needsServer && !hasDemoLinks) {
  test('B5: with a demo link outside the local stack should let nobody in', async ({
    openBrowser,
  }) => {
    const page = await openPage(await openBrowser(), '/join#demo-en');

    await expect(page.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
  });
}
