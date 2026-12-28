import { expect, type Page } from '@playwright/test';
import { plainContent } from '../../../apps/web/app/writing/start-text.ts';
import type { RichText } from '../../../packages/model/src/index.ts';
import { test } from '../coverage.ts';
import { openBench } from './compare.ts';

/** Types a space at the end of the first line. */
async function withSpace(page: Page, text: string): Promise<RichText> {
  await openBench(page);
  await page.evaluate((shown) => {
    window.lists.open(shown);
  }, text);
  await page.keyboard.type(' ');
  return contentOf(page);
}

const contentOf = (page: Page): Promise<RichText> => page.evaluate(() => window.lists.content());

for (const [name, sign, attrs] of [
  ['a hyphen', '-', { list: 'bullet', level: 0 }],
  ['an asterisk', '*', { list: 'bullet', level: 0 }],
  ['a one with a dot', '1.', { list: 'number', level: 0 }],
  ['empty brackets', '[]', { list: 'check', level: 0, checked: false }],
  ['ticked brackets', '[x]', { list: 'check', level: 0, checked: true }],
] as const) {
  test(`OBJ-01 AK3: with ${name} and a space ahead of a line should make a list`, async ({
    page,
  }) => {
    const { content } = await withSpace(page, `${sign}\nnext`);

    expect(content).toEqual([
      { type: 'paragraph', attrs },
      { type: 'paragraph', content: [{ type: 'text', text: 'next' }] },
    ]);
  });
}

for (const text of ['a -', '2.', '-a', '']) {
  test(`with "${text}" and a space should only write it`, async ({ page }) => {
    expect(await withSpace(page, text)).toEqual(plainContent(`${text} `));
  });
}

test('with a list nobody wanted should bring back the sign', async ({ page }) => {
  await withSpace(page, '-');

  await page.evaluate(() => {
    window.lists.bringSignBack();
  });

  expect(await contentOf(page)).toEqual(plainContent('- '));
});
